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
        extraction_result = await DocumentProcessingOrchestrator.process(
            file_stream, file_name, mime_type, len(file_bytes)
        )
        extracted_text = extraction_result.get("text", "")
        extraction_metadata = extraction_result.get("metadata", {})
        extraction_metadata["format"] = mime_type
        extraction_metadata["fileName"] = file_name

        attachments = []
        if not extracted_text or len(extracted_text.strip()) < 50:
            extraction_metadata["needsMultimodal"] = True
            file_b64 = base64.b64encode(file_bytes).decode("utf-8")
            if mime_type and mime_type.startswith("image/"):
                attachments.append(
                    {
                        "kind": "image",
                        "mimeType": mime_type,
                        "fileName": file_name,
                        "data": file_b64,
                    }
                )
                extracted_text = f"[Image document: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached image."
            elif mime_type == "application/pdf":
                attachments.append(
                    {
                        "kind": "pdf",
                        "mimeType": mime_type,
                        "fileName": file_name,
                        "data": file_b64,
                    }
                )
                extracted_text = f"[Scanned PDF: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached PDF."

        if modules_count == 0:
            logger.error(
                f"[Stage: Orchestration] '{file_name}': pipeline produced 0 modules. "
                f"Text length was {len(extracted_text)} chars. "
                f"This should not happen — the pipeline has a fallback."
            )

        # 4. Set custom response headers
        response.headers["X-Processing-Tier"] = stats.tier_used
        response.headers["X-Model-Used"] = stats.model_used
        response.headers["X-Confidence-Score"] = f"{stats.local_confidence:.1f}"

        return {
            "success": True,
            "bundleName": result_data.get(
                "bundleName",
                file_name.rsplit(".", 1)[0] if "." in file_name else "Document",
            ),
            "modules": result_data.get("modules", []),
            "metadata": extraction_metadata,
            "extractedStructure": result_data.get("extractedStructure", {}),
            "processingStats": result_data.get(
                "processingStats",
                {
                    "tier": stats.tier_used,
                    "percentByCode": getattr(stats, "pct_by_code", 100.0),
                    "percentByML": getattr(stats, "pct_by_ml", 0.0),
                    "percentByLLM": getattr(stats, "pct_by_llm", 0.0),
                    "totalForms": getattr(stats, "total_forms", 0),
                    "totalFields": getattr(stats, "total_fields", 0),
                    "confidence": stats.local_confidence,
                    "model": stats.model_used,
                    "latencyMs": round(stats.api_latency_ms),
                },
            ),
        }

    except AIException:
        raise
    except Exception as e:
        logger.error(f"Document analysis failed: {str(e)}", exc_info=True)
        raise AIException(f"Document analysis failed: {str(e)}", status_code=500)
    finally:
        await document.close()
