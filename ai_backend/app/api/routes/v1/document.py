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
        
        def extract_fields(node):
            fields = []
            if node.node_type == "FIELD":
                fields.append({
                    "id": node.node_id,
                    "name": node.text.strip(),
                    "type": node.metadata.get("fieldType", "text"),
                    "required": node.metadata.get("required", False),
                    "confidence": node.metadata.get("confidence", 0),
                    "originalText": node.text
                })
            for child in node.children:
                fields.extend(extract_fields(child))
            return fields

        def find_modules(node):
            if node.node_type == "MODULE":
                modules_list.append({
                    "id": node.node_id,
                    "name": node.text.strip(),
                    "fields": extract_fields(node)
                })
            else:
                for child in node.children:
                    find_modules(child)

        if context.root_node:
            find_modules(context.root_node)
            if not modules_list:
                modules_list.append({
                    "id": context.root_node.node_id,
                    "name": context.root_node.text.strip() or "Document Module",
                    "fields": extract_fields(context.root_node)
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
