"""
Code-First Pipeline Orchestrator
===================================
The master orchestrator replacing HybridOrchestrator's logic.

Priority Order (Non-Negotiable):
1. Rule-Based Engine (Phase 1-3)
2. Python Processing (Phase 2)
3. ML Models (Phase 4)
4. LLM API (Fallback only)

Logs per-stage timing, code/ML/LLM percentages, and full audit trail.
"""

import time
import logging
from typing import Dict, Any, Tuple, List

from app.core.config import settings
from app.services.pipeline.phase1_parser import phase1_parser
from app.services.pipeline.phase2_structure import phase2_structure, DocumentHierarchy, FieldNode
from app.services.pipeline.phase3_fields import phase3_fields
from app.services.pipeline.phase4_ml import phase4_ml
from app.services.ai.llm_fallback import llm_fallback
from app.services.pipeline.pipeline_logger import (
    PipelineRunLog, StageLog, create_stage_timer, finish_stage
)
from app.services.pipeline.confidence import should_escalate_to_llm

logger = logging.getLogger("ai_backend.pipeline.orchestrator")


class CodeFirstOrchestrator:
    """
    Master orchestrator for the code-first document analysis pipeline.
    
    Flow:
    Phase 1 (Parse)   → Code only
    Phase 2 (Structure)→ Code only
    Phase 3 (Fields)   → Deterministic rules
    Phase 4 (ML)       → RapidFuzz + classifier for low-confidence fields
    LLM Fallback       → Only if ML still uncertain, logged + cached
    """

    async def analyze(
        self, text: str, metadata: dict, attachments: list = None
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """
        Run the full code-first pipeline.
        
        Args:
            text: Extracted document text
            metadata: Document metadata
            attachments: Optional multimodal attachments
            
        Returns:
            Tuple of (result_dict, processing_stats_dict)
        """
        attachments = attachments or []
        run_log = PipelineRunLog(
            file_name=metadata.get("fileName", ""),
            file_format=metadata.get("documentType", "unknown"),
            total_start_ms=time.time() * 1000,
        )

        try:
            # ═══ Phase 1: Document Parsing (Code Only) ═══
            logger.info(f"Pipeline: Phase 1 — Parsing '{run_log.file_name}'")
            parsed_doc = phase1_parser.parse(text, metadata)
            run_log.parse = parsed_doc.stage_log

            # ═══ Phase 2: Structure Engine (Code Only) ═══
            logger.info("Pipeline: Phase 2 — Building hierarchy")
            hierarchy = phase2_structure.build(parsed_doc)
            run_log.structure = hierarchy.stage_log

            # ═══ Phase 3: Field Detection (Deterministic Rules) ═══
            logger.info("Pipeline: Phase 3 — Detecting fields")
            hierarchy = phase3_fields.detect(hierarchy)
            run_log.fields = getattr(hierarchy, '_fields_stage', None)

            # ═══ Phase 4: ML Classification (Low-Confidence Fields) ═══
            logger.info("Pipeline: Phase 4 — ML classification")
            hierarchy = phase4_ml.classify(hierarchy)
            run_log.ml = getattr(hierarchy, '_ml_stage', None)

            # ═══ LLM Fallback (Only if necessary) ═══
            uncertain_fields = phase4_ml.get_uncertain_fields(hierarchy)
            if uncertain_fields and settings.ENABLE_LLM_FALLBACK:
                logger.info(f"Pipeline: LLM fallback for {len(uncertain_fields)} uncertain fields")
                context = text[:500] if text else ""
                call_logs = await llm_fallback.resolve_fields(uncertain_fields, context)
                run_log.llm_calls = call_logs
            elif uncertain_fields:
                logger.info(f"Pipeline: {len(uncertain_fields)} uncertain fields (LLM disabled)")

            # ═══ Build Final Result ═══
            result = self._build_result(hierarchy, run_log)

            # ═══ Compute Statistics ═══
            self._compute_stats(hierarchy, run_log)
            run_log.total_end_ms = time.time() * 1000
            run_log.emit()

            stats = run_log.to_dict()
            return result, stats

        except Exception as e:
            logger.error(f"Pipeline failed: {e}", exc_info=True)
            run_log.total_end_ms = time.time() * 1000
            # Return result with error info — never return empty modules
            import uuid
            file_name = metadata.get("fileName", "Document")
            error_result = {
                "bundleName": file_name.rsplit(".", 1)[0] if "." in file_name else file_name,
                "modules": [{
                    "id": str(uuid.uuid4()),
                    "moduleId": f"mod_{uuid.uuid4().hex[:8]}",
                    "name": file_name.rsplit(".", 1)[0] if "." in file_name else "Document",
                    "icon": "📄",
                    "description": f"Fallback: pipeline error ({type(e).__name__})",
                    "fields": [{
                        "id": str(uuid.uuid4()),
                        "name": "content",
                        "label": "Document Content",
                        "type": "textarea",
                        "required": False,
                        "confidence": 0.0,
                        "resolvedBy": "fallback",
                        "sourceRef": {},
                    }],
                }],
                "extractedStructure": {"totalForms": 1, "totalFields": 1, "error": str(e)},
            }
            return error_result, run_log.to_dict()

    def _build_result(self, hierarchy: DocumentHierarchy, run_log: PipelineRunLog) -> Dict[str, Any]:
        """Build the API-compatible result dict from the hierarchy."""
        modules = []

        for form in hierarchy.forms:
            fields_list = []
            for section in form.sections:
                for fld in section.fields:
                    field_dict = fld.to_dict()
                    fields_list.append(field_dict)

            if not fields_list:
                logger.warning(
                    f"Pipeline: Form '{form.name}' has 0 fields "
                    f"({len(form.sections)} sections). Skipping empty form."
                )
                continue

            module = {
                "id": form.form_id,
                "moduleId": f"mod_{form.form_id[:8]}",
                "name": form.name,
                "icon": form.icon,
                "description": f"Auto-detected: {form.name}",
                "fields": fields_list,
            }
            modules.append(module)

        # Validation: never silently return empty
        if not modules:
            total_blocks = len(hierarchy.forms)
            logger.error(
                f"Pipeline produced 0 modules from {total_blocks} forms. "
                f"Document: '{run_log.file_name}', format: '{run_log.file_format}'. "
                f"This indicates the document text was not classifiable into fields. "
                f"Generating a fallback module from raw text."
            )
            # Instead of returning empty, create a fallback module
            import uuid
            fallback_fields = []
            # Try to extract ANY content from the hierarchy
            for form in hierarchy.forms:
                for section in form.sections:
                    for fld in section.fields:
                        fallback_fields.append(fld.to_dict())
            if not fallback_fields:
                # Last resort: create a single field from raw text
                fallback_fields.append({
                    "id": str(uuid.uuid4()),
                    "name": "content",
                    "label": "Content",
                    "type": "textarea",
                    "required": False,
                    "confidence": 0.0,
                    "resolvedBy": "code",
                    "sourceRef": {},
                })
            modules.append({
                "id": str(uuid.uuid4()),
                "moduleId": f"mod_{uuid.uuid4().hex[:8]}",
                "name": hierarchy.collection_name or "Document",
                "icon": "📄",
                "description": "Auto-detected from document content",
                "fields": fallback_fields,
            })

        logger.info(
            f"Pipeline: Built {len(modules)} modules with "
            f"{sum(len(m['fields']) for m in modules)} total fields"
        )

        return {
            "bundleName": hierarchy.collection_name,
            "modules": modules,
            "extractedStructure": {
                "totalForms": len(modules),
                "totalFields": sum(len(m["fields"]) for m in modules),
            },
        }

    def _compute_stats(self, hierarchy: DocumentHierarchy, run_log: PipelineRunLog):
        """Compute code/ML/LLM percentage breakdown."""
        code_count = 0
        ml_count = 0
        llm_count = 0

        for form in hierarchy.forms:
            for section in form.sections:
                for fld in section.fields:
                    if fld.resolved_by == "code":
                        code_count += 1
                    elif fld.resolved_by == "ml":
                        ml_count += 1
                    elif fld.resolved_by == "llm":
                        llm_count += 1
                    else:
                        code_count += 1  # Default to code

        run_log.total_forms = len(hierarchy.forms)
        run_log.total_fields = code_count + ml_count + llm_count
        run_log.fields_by_code = code_count
        run_log.fields_by_ml = ml_count
        run_log.fields_by_llm = llm_count

    def _empty_result(self, file_name: str) -> Dict[str, Any]:
        """Return a minimal result on pipeline failure."""
        import uuid
        return {
            "bundleName": file_name or "Document",
            "modules": [{
                "id": str(uuid.uuid4()),
                "moduleId": f"mod_{uuid.uuid4().hex[:8]}",
                "name": "Document Content",
                "icon": "📄",
                "description": "Pipeline could not extract structure",
                "fields": [{
                    "id": str(uuid.uuid4()),
                    "name": "content",
                    "label": "Content",
                    "type": "textarea",
                    "required": False,
                    "confidence": 0.0,
                    "resolvedBy": "code",
                    "sourceRef": {},
                }],
            }],
            "extractedStructure": {"totalForms": 1, "totalFields": 1},
        }


# Singleton
code_first_orchestrator = CodeFirstOrchestrator()
