from fastapi import APIRouter, UploadFile, File, Depends, Response, Form
from app.core.exceptions import AIException
from app.core.config import settings
from app.core.security import verify_api_key
from app.core.logger import logging
import asyncio
import io
import re
import time

from app.services.orchestrator.engine import EnterpriseAIOrchestrator
from app.services.document_processing.factory import DocumentProcessingOrchestrator
from app.services.knowledge.orchestrator import intelligence_orchestrator
from app.services.knowledge.explainability_engine import explainability_engine

router = APIRouter()
logger = logging.getLogger("ai_backend.document")


@router.post("/process", dependencies=[Depends(verify_api_key)])
async def process_document_enterprise(
    response: Response,
    document: UploadFile = File(...),
    user_id: str = Form(...),
    institute_id: str = Form(...),
    department: str = Form(None),
) -> dict:
    """Phase 8: Enterprise AI Orchestrator endpoint."""
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(
            f"File exceeds max size ({settings.MAX_FILE_SIZE_MB}MB).", status_code=413
        )

    mime_type = document.content_type
    file_name = document.filename
    file_bytes = await document.read()

    logger.info(f"Orchestrating enterprise document: {file_name} ({mime_type})")
    try:
        file_stream = io.BytesIO(file_bytes)
        result = await EnterpriseAIOrchestrator.process_document(
            file_stream=file_stream,
            filename=file_name,
            mime_type=mime_type,
            size=len(file_bytes),
            user_id=user_id,
            institute_id=institute_id,
            department=department,
        )
        return result
    except Exception as e:
        logger.error(f"Enterprise Orchestration failed: {str(e)}")
        raise AIException(f"Orchestration Failed: {str(e)}", status_code=500)
    finally:
        await document.close()


@router.post("/parse", dependencies=[Depends(verify_api_key)])
async def parse_document(document: UploadFile = File(...)) -> dict:
    """Legacy extraction endpoint."""
    mime_type = document.content_type
    file_name = document.filename
    size = document.size or 0
    try:
        result = await DocumentProcessingOrchestrator.process(
            document.file, file_name, mime_type, size
        )
        return result
    finally:
        document.file.close()


@router.post("/analyze", dependencies=[Depends(verify_api_key)])
async def analyze_document(
    response: Response, document: UploadFile = File(...)
) -> dict:
    """
    Phase 3 Intelligence Engine endpoint.

    Pipeline (9 stages):
      1. Parse (spreadsheet / PDF / DOCX / OCR)
      2. LayoutClassification
      3. HierarchyConstruction (1:1 section → MODULE node)
      4. HierarchyValidation
      5. FieldDetection
      6. FieldFilter (semantic noise removal)
      7. ConfidenceValidator (per-level scoring + review flags)
      8. RelationshipMapping
      9. ModuleGeneration (Phase 3 — authoritative 1:1 mapper)
     10. CrossReference (shared-field relationship detection)
     11. QAValidator (per-module quality gate)
     12. [Optional] LLM escalation (low-confidence sections only)

    Response includes:
    - modules[]: exactly one entry per validated section
    - modules[].fields[].sourceRef: exact cell origin
    - modules[].fields[].standardKey: AliasEngine-resolved key
    - modules[].fields[].semanticRole: field semantic role
    - modules[].category: academic category
    - modules[].roleAccess: inferred role access
    - modules[].qualityScore: 0-100 quality score
    - modules[].qualityIssues[]: per-module validation issues
    - crossModuleRelationships[]: shared institutional fields
    - reviewFlags[]: low-confidence section warnings
    - failedModules[]: modules excluded by QA
    - qualityReport: overall QA summary
    """
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(
            f"File exceeds maximum upload size ({settings.MAX_FILE_SIZE_MB}MB).",
            status_code=413,
        )

    mime_type = document.content_type
    file_name = document.filename or ""
    allowed_exts = {
        "pdf", "docx", "doc", "csv", "xlsx", "xls",
        "png", "jpg", "jpeg", "webp", "tiff", "tif", "txt",
    }
    ext = file_name.split(".")[-1].lower() if "." in file_name else ""
    if ext and ext not in allowed_exts:
        raise AIException(f"Unsupported file format: '.{ext}'", status_code=415)

    file_bytes = await document.read()
    t_start = time.monotonic()

    try:
        file_stream = io.BytesIO(file_bytes)

        from app.services.orchestrator.qa_engine import QAEngine
        from app.services.module_detection.engine import ModuleDetectionEngine
        from app.db.connection import get_db

        # ── Stage 1–11: Full code pipeline ────────────────────────────────────
        context = await QAEngine.process_with_healing(
            file_stream, file_name, mime_type, len(file_bytes)
        )

        # ── Phase 3: Read authoritative modules from generated_modules ─────────
        code_modules = context.global_metadata.get("generated_modules", [])
        failed_modules = context.global_metadata.get("failedModules", [])
        quality_report = context.global_metadata.get("qualityReport", {})
        cross_refs = context.global_metadata.get("crossModuleRelationships", [])

        # ── Targeted LLM escalation (low-confidence sections only) ────────────
        llm_escalation_queue = context.global_metadata.get("llm_escalation_queue", [])
        llm_corrected_modules = []

        if llm_escalation_queue:
            logger.info(
                f"[Analyze] Escalating {len(llm_escalation_queue)} section(s) to LLM "
                f"for '{file_name}'."
            )
            llm_corrected_modules = await ModuleDetectionEngine.resolve_low_confidence_sections(
                llm_escalation_queue, file_name
            )

        # ── Merge: code modules + LLM corrections ────────────────────────────
        modules_list = _merge_modules(code_modules, llm_corrected_modules)

        modules_count = len(modules_list)
        total_fields = sum(len(m.get("fields", [])) for m in modules_list)

        if modules_count == 0:
            logger.error(
                f"[Analyze] '{file_name}': Pipeline produced 0 modules. "
                f"Document may be empty, image-only, or in an unsupported layout."
            )

        # ── Confidence and stats ───────────────────────────────────────────────
        avg_confidence = (
            sum(m.get("confidence", 0) for m in modules_list) / modules_count
            if modules_count > 0 else 0.0
        )
        human_review = context.global_metadata.get("human_review_required", False)
        pipeline_confidence = round(
            50.0 if human_review else (avg_confidence * 100), 2
        )
        latency_ms = round((time.monotonic() - t_start) * 1000, 1)

        tier_used = "enterprise_p5"
        model_used = "intelligence-pipeline-v5"

        # ── Phase 5: Intelligence Orchestrator (async, non-blocking) ──────────
        # Build a document_id from the filename for graph entity keying
        import uuid, hashlib
        doc_id = hashlib.md5(f"{file_name}:{len(file_bytes)}".encode()).hexdigest()
        # Read institute_id from form if provided, fallback to context metadata
        _institute_id = context.global_metadata.get("institute_id", "unknown")
        sections_for_orchestrator = [
            {"name": m.get("name", ""), "fields": m.get("fields", [])}
            for m in modules_list
        ]

        # Generate per-module confidence explanations
        explanations = []
        for mod in modules_list:
            matched_rules = mod.get("matchedKeywords", [])
            hist_count = mod.get("historicalMatches", 0)
            sem_score = float(mod.get("confidence", 0.7))
            explanation = explainability_engine.explain_parsing_decision(
                section_name=mod.get("name", ""),
                matched_rules=matched_rules,
                historical_matches=hist_count,
                semantic_score=sem_score,
            )
            explanations.append({
                "module": mod.get("name", ""),
                **explanation.to_dict(),
            })

        # Fire-and-forget intelligence pipeline (does not block response)
        try:
            db = get_db()
            asyncio.ensure_future(
                intelligence_orchestrator.on_document_analyzed(
                    db=db,
                    institute_id=_institute_id,
                    document_id=doc_id,
                    sections=sections_for_orchestrator,
                    generated_modules=modules_list,
                    parsing_accuracy=avg_confidence,
                    processing_time_ms=latency_ms,
                )
            )
        except Exception as orch_err:
            logger.warning(f"[Analyze] Intelligence orchestrator unavailable: {orch_err}")

        # ── Set response headers ───────────────────────────────────────────────
        response.headers["X-Processing-Tier"] = tier_used
        response.headers["X-Model-Used"] = model_used
        response.headers["X-Confidence-Score"] = f"{pipeline_confidence:.1f}"
        response.headers["X-Modules-Count"] = str(modules_count)
        response.headers["X-LLM-Escalations"] = str(len(llm_escalation_queue))
        response.headers["X-Review-Flags"] = str(len(context.review_flags))
        response.headers["X-Failed-Modules"] = str(len(failed_modules))

        return {
            "success": True,
            "bundleName": file_name.rsplit(".", 1)[0] if "." in file_name else "Document",
            # Phase 3: Authoritative 1:1 section→module list
            "modules": modules_list,
            # Phase 3: Modules excluded by QA
            "failedModules": failed_modules,
            # Phase 2: Review flags
            "reviewFlags": context.review_flags,
            # Phase 3: Cross-module shared field relationships
            "crossModuleRelationships": cross_refs,
            # Phase 3: Overall QA report
            "qualityReport": quality_report,
            "metadata": context.global_metadata,
            "extractedStructure": context.root_node.to_dict() if context.root_node else {},
            # Phase 5: Intelligence metadata
            "analysisIntelligence": {
                "documentId": doc_id,
                "explanations": explanations,
                # recommendations are written async; poll /knowledge/proactive/{doc_id}
                "recommendationsEndpoint": f"/api/v1/knowledge/proactive/{doc_id}",
            },
            "processingStats": {
                "tier": tier_used,
                "model": model_used,
                "confidence": pipeline_confidence,
                "totalModules": modules_count,
                "failedModules": len(failed_modules),
                "totalFields": total_fields,
                "llmEscalations": len(llm_escalation_queue),
                "reviewFlags": len(context.review_flags),
                "crossModuleRelationships": len(cross_refs),
                "humanReviewRequired": human_review,
                "latencyMs": latency_ms,
            },
        }

    except AIException:
        raise
    except Exception as e:
        logger.error(f"Document analysis failed: {str(e)}", exc_info=True)
        raise AIException(f"Document analysis failed: {str(e)}", status_code=500)
    finally:
        await document.close()


# ─────────────────────────────────────────────────────────────────────────────
# Merge helpers
# ─────────────────────────────────────────────────────────────────────────────

def _merge_modules(code_modules: list, llm_modules: list) -> list:
    """
    Merge code-parsed (authoritative) modules with LLM-corrected modules.
    LLM modules augment: they add fields to low-confidence sections or
    create new modules for sections the code parser couldn't structure.
    Deduplication by name prevents the same section appearing twice.
    """
    if not llm_modules:
        return code_modules

    seen_names = {m["name"].lower().strip() for m in code_modules}
    merged = list(code_modules)

    for llm_mod in llm_modules:
        norm_name = llm_mod["name"].lower().strip()
        if norm_name not in seen_names:
            merged.append(llm_mod)
            seen_names.add(norm_name)
        else:
            # Supplement the code module's fields with LLM-detected ones
            for cm in merged:
                if cm["name"].lower().strip() == norm_name:
                    seen_fields = {f["name"] for f in cm["fields"]}
                    for lf in llm_mod.get("fields", []):
                        if lf["name"] not in seen_fields:
                            cm["fields"].append({**lf, "resolvedByLLM": True})
                            seen_fields.add(lf["name"])
                    break

    return merged
