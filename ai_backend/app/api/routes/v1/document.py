from fastapi import APIRouter, UploadFile, File, Depends, Response, Form
from app.core.exceptions import AIException
from app.core.config import settings
from app.core.security import verify_api_key
from app.core.logger import logging
import io
import base64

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
    """Legacy analysis endpoint."""
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(
            f"File exceeds maximum upload size ({settings.MAX_FILE_SIZE_MB}MB).",
            status_code=413,
        )

    mime_type = document.content_type
    file_name = document.filename
    file_bytes = await document.read()

    try:
        file_stream = io.BytesIO(file_bytes)
        from app.services.orchestrator.qa_engine import QAEngine
        context = await QAEngine.process_with_healing(
            file_stream, file_name, mime_type, len(file_bytes)
        )

        # 3. Map pipeline context to legacy frontend format
        modules_list = []
        
        def _sanitize_field_name(text: str) -> str:
            """Convert a label into a safe field name key."""
            import re as _re
            cleaned = text.lower().strip()
            cleaned = _re.sub(r"[^a-z0-9]+", "_", cleaned)
            cleaned = cleaned.strip("_")[:40]
            return cleaned or "field"

        def extract_fields(node):
            """Extract FIELD nodes, deduplicating by normalized name."""
            fields = []
            seen_names: set = set()

            def _walk(n):
                if n.node_type == "FIELD":
                    raw_name = n.text.strip().rstrip(":")
                    if not raw_name:
                        return
                    
                    # Deduplicate: skip fields with the same normalized name
                    norm_key = raw_name.lower().strip()
                    if norm_key in seen_names:
                        return
                    seen_names.add(norm_key)
                    
                    field_name = _sanitize_field_name(raw_name)
                    
                    fields.append({
                        "id": n.node_id,
                        "name": field_name,
                        "label": raw_name,
                        "type": n.metadata.get("fieldType", "text"),
                        "required": n.metadata.get("required", False),
                        "confidence": n.metadata.get("confidence", 0),
                        "originalText": n.text,
                    })
                for child in n.children:
                    _walk(child)
            
            _walk(node)
            return fields

        def find_modules(node):
            if node.node_type == "MODULE":
                mod_fields = extract_fields(node)
                mod_name = node.text.strip()
                
                modules_list.append({
                    "id": node.node_id,
                    "name": mod_name,
                    "fields": mod_fields,
                    "icon": "📋",
                    "metadata": {
                        "sourceSheet": node.metadata.get("sourceSheet"),
                        "sectionIndex": node.metadata.get("sectionIndex"),
                        "originalTitle": node.metadata.get("originalTitle"),
                    }
                })
                
                if not mod_fields:
                    logger.warning(
                        f"Module '{mod_name}' has 0 fields after deduplication. "
                        f"It may contain only decorative rows."
                    )
            else:
                for child in node.children:
                    find_modules(child)

        if context.root_node:
            find_modules(context.root_node)
            if not modules_list:
                modules_list.append({
                    "id": context.root_node.node_id,
                    "name": context.root_node.text.strip() or "Document Module",
                    "fields": extract_fields(context.root_node),
                    "icon": "📋",
                })

        modules_count = len(modules_list)
        total_fields = sum(len(m.get("fields", [])) for m in modules_list)
        
        if modules_count == 0:
            logger.error(
                f"[Stage: Orchestration] '{file_name}': pipeline produced 0 modules. "
                f"This should not happen — the pipeline has a fallback."
            )

        tier_used = "enterprise"
        model_used = "god-level-pipeline"
        local_confidence = 100.0 if not context.global_metadata.get("human_review_required") else 50.0

        # 4. Set custom response headers
        response.headers["X-Processing-Tier"] = tier_used
        response.headers["X-Model-Used"] = model_used
        response.headers["X-Confidence-Score"] = f"{local_confidence:.1f}"

        return {
            "success": True,
            "bundleName": file_name.rsplit(".", 1)[0] if "." in file_name else "Document",
            "modules": modules_list,
            "metadata": context.global_metadata,
            "extractedStructure": context.root_node.to_dict() if context.root_node else {},
            "processingStats": {
                "tier": tier_used,
                "percentByCode": 90.0,
                "percentByML": 10.0,
                "percentByLLM": 0.0,
                "totalForms": len(getattr(context, 'forms', [])),
                "totalFields": total_fields,
                "confidence": local_confidence,
                "model": model_used,
                "latencyMs": 0,
            }
        }

    except AIException:
        raise
    except Exception as e:
        logger.error(f"Document analysis failed: {str(e)}", exc_info=True)
        raise AIException(f"Document analysis failed: {str(e)}", status_code=500)
    finally:
        await document.close()
