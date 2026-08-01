from fastapi import APIRouter, UploadFile, File, Depends, Response, Form
from app.core.exceptions import AIException
from app.core.config import settings
from app.core.security import verify_api_key
from app.core.logger import logging
import io
import re

from app.services.orchestrator.engine import EnterpriseAIOrchestrator
from app.services.document_processing.factory import DocumentProcessingOrchestrator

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
    """
    Phase 8: Enterprise AI Orchestrator endpoint.
    Runs the complete 8-phase lifecycle:
    Upload → Intelligence Pipeline → Knowledge Brain → AutoFill → Export
    """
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
    Phase 2 Intelligence Engine endpoint.

    Pipeline:
    1. QA Engine (code parsing + self-healing)
    2. FieldFilter (semantic noise removal)
    3. ConfidenceValidator (per-level scoring + review flags)
    4. Targeted LLM escalation (low-confidence sections only)
    5. Module generation (flat field output with full traceability)

    Response includes:
    - modules[].fields[].sourceRef: exact sheet/row/col origin
    - reviewFlags: structured warnings for ambiguous sections
    - processingStats: tier, confidence, LLM usage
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

    try:
        file_stream = io.BytesIO(file_bytes)

        from app.services.orchestrator.qa_engine import QAEngine
        from app.services.module_detection.engine import ModuleDetectionEngine

        # ── Stage 1–5c: Full code pipeline (parse + filter + validate) ──
        context = await QAEngine.process_with_healing(
            file_stream, file_name, mime_type, len(file_bytes)
        )

        # ── Collect code-parser module output ──
        code_modules = _build_flat_modules_from_context(context)

        # ── Stage LLM: Targeted escalation for low-confidence sections ──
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

        # ── Merge: code modules + LLM corrections ──
        # LLM-corrected sections replace or augment code-parser results
        modules_list = _merge_modules(code_modules, llm_corrected_modules)

        modules_count = len(modules_list)
        total_fields = sum(len(m.get("fields", [])) for m in modules_list)

        if modules_count == 0:
            logger.error(
                f"[Analyze] '{file_name}': Pipeline produced 0 modules. "
                f"Document may be empty or unreadable."
            )

        # ── Confidence and stats ──
        avg_confidence = (
            sum(m.get("confidence", 0) for m in modules_list) / modules_count
            if modules_count > 0 else 0.0
        )
        tier_used = "enterprise_p2"
        model_used = "intelligence-pipeline-v2"
        human_review = context.global_metadata.get("human_review_required", False)
        pipeline_confidence = 50.0 if human_review else avg_confidence

        # ── Set response headers ──
        response.headers["X-Processing-Tier"] = tier_used
        response.headers["X-Model-Used"] = model_used
        response.headers["X-Confidence-Score"] = f"{pipeline_confidence:.1f}"
        response.headers["X-LLM-Escalations"] = str(len(llm_escalation_queue))
        response.headers["X-Review-Flags"] = str(len(context.review_flags))

        return {
            "success": True,
            "bundleName": file_name.rsplit(".", 1)[0] if "." in file_name else "Document",
            "modules": modules_list,
            # Phase 2: Review flags from ConfidenceValidatorStage
            "reviewFlags": context.review_flags,
            "metadata": context.global_metadata,
            "extractedStructure": context.root_node.to_dict() if context.root_node else {},
            "processingStats": {
                "tier": tier_used,
                "model": model_used,
                "confidence": round(pipeline_confidence, 2),
                "totalModules": modules_count,
                "totalFields": total_fields,
                "llmEscalations": len(llm_escalation_queue),
                "reviewFlags": len(context.review_flags),
                "humanReviewRequired": human_review,
                "latencyMs": 0,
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
# Helper functions
# ─────────────────────────────────────────────────────────────────────────────

def _sanitize_field_name(text: str) -> str:
    """Convert a label to a snake_case field name."""
    cleaned = text.lower().strip()
    cleaned = re.sub(r"[^a-z0-9]+", "_", cleaned)
    cleaned = cleaned.strip("_")[:40]
    return cleaned or "field"


def _build_flat_modules_from_context(context) -> list:
    """
    Convert the PipelineContext's flat field arrays into the module list
    format expected by the frontend.

    Phase 2: Includes sourceRef and confidence on every field.
    """
    # Group fields by their module
    module_map = {}

    # Build module index from context.modules
    for mod in getattr(context, "modules", []):
        module_map[mod["id"]] = {
            "id": mod["id"],
            "name": mod.get("name", "Unnamed Module"),
            "icon": _pick_icon(mod.get("name", "")),
            "confidence": mod.get("confidence", 0.8) * 100,
            "fields": [],
            "metadata": mod.get("metadata", {}),
        }

    # Map fields to their parent module
    # Fields are linked to modules via the hierarchy: COLLECTION → MODULE → FORM → SECTION → FIELD
    # We use the module ordering to assign fields in document order
    if module_map:
        module_ids = list(module_map.keys())
        fields = getattr(context, "fields", [])

        # Simple partition: distribute fields across modules proportionally
        fields_per_module = _partition_fields_to_modules(
            fields, getattr(context, "sections", []), module_ids
        )

        for mod_id, field_list in fields_per_module.items():
            if mod_id in module_map:
                seen = set()
                for field in field_list:
                    field_name = field.get("name", "")
                    if not field_name or field_name in seen:
                        continue
                    seen.add(field_name)

                    module_map[mod_id]["fields"].append({
                        "id": field.get("id", f"field_{len(seen)}"),
                        "name": _sanitize_field_name(field_name),
                        "label": field_name,
                        "type": field.get("type", "text"),
                        "required": field.get("required", False),
                        "confidence": round(field.get("confidence", 0.7) * 100, 1),
                        # Phase 2: Source traceability
                        "sourceRef": field.get("sourceRef", {}),
                    })

    result = list(module_map.values())

    # If context has no modules (empty doc), return empty list
    if not result and not getattr(context, "fields", []):
        return []

    # If context has fields but no named modules, create a single default module
    if not result and getattr(context, "fields", []):
        fields = context.fields
        seen = set()
        flat_fields = []
        for f in fields:
            fname = f.get("name", "")
            if fname and fname not in seen:
                seen.add(fname)
                flat_fields.append({
                    "id": f.get("id", ""),
                    "name": _sanitize_field_name(fname),
                    "label": fname,
                    "type": f.get("type", "text"),
                    "required": f.get("required", False),
                    "confidence": round(f.get("confidence", 0.7) * 100, 1),
                    "sourceRef": f.get("sourceRef", {}),
                })
        file_name = getattr(context, "file_name", "Document")
        result = [{
            "id": "mod_0",
            "name": file_name.rsplit(".", 1)[0] if "." in file_name else file_name,
            "icon": "📋",
            "confidence": 80.0,
            "fields": flat_fields,
            "metadata": {},
        }]

    return result


def _partition_fields_to_modules(
    fields: list, sections: list, module_ids: list
) -> dict:
    """
    Distribute fields across modules by document order.
    Since modules and sections are both in document order, we divide fields evenly.
    """
    if not module_ids or not fields:
        return {}

    result = {mid: [] for mid in module_ids}

    if len(module_ids) == 1:
        result[module_ids[0]] = fields
        return result

    # Divide fields proportionally across modules
    chunk = max(1, len(fields) // len(module_ids))
    for i, mid in enumerate(module_ids):
        start = i * chunk
        end = start + chunk if i < len(module_ids) - 1 else len(fields)
        result[mid] = fields[start:end]

    return result


def _merge_modules(code_modules: list, llm_modules: list) -> list:
    """
    Merge code-parsed modules with LLM-corrected modules.
    LLM modules augment the list (they represent resolved uncertain sections).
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
            # Find the code module with this name and supplement its fields
            for cm in merged:
                if cm["name"].lower().strip() == norm_name:
                    seen_fields = {f["name"] for f in cm["fields"]}
                    for lf in llm_mod.get("fields", []):
                        if lf["name"] not in seen_fields:
                            cm["fields"].append(lf)
                            seen_fields.add(lf["name"])
                    break

    return merged


# Icon mapping for common module types
_ICON_MAP = {
    "research": "🔬", "grant": "💰", "faculty": "👤", "student": "🎓",
    "publication": "📄", "patent": "💡", "conference": "🎤", "project": "📋",
    "placement": "💼", "department": "🏢", "course": "📚", "lab": "🧪",
    "library": "📖", "hostel": "🏠", "finance": "💳", "scholarship": "🏆",
    "alumni": "🤝", "event": "📅", "exam": "📝", "attendance": "✅",
    "infrastructure": "🏗️", "accreditation": "🎖️",
}


def _pick_icon(module_name: str) -> str:
    """Pick an appropriate emoji icon for a module based on its name."""
    name_lower = module_name.lower()
    for key, icon in _ICON_MAP.items():
        if key in name_lower:
            return icon
    return "📋"
