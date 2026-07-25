from fastapi import APIRouter, UploadFile, File, Depends, Response
from app.core.exceptions import AIException
from app.services.document_processing.factory import DocumentProcessingOrchestrator
from app.services.ai.orchestrator import hybrid_orchestrator
from app.core.config import settings
from app.core.security import verify_api_key
from app.core.logger import logging
import base64

router = APIRouter()
logger = logging.getLogger("ai_backend.document")

@router.post("/parse", dependencies=[Depends(verify_api_key)])
async def parse_document(document: UploadFile = File(...)) -> dict:
    """
    Production-ready document processing pipeline.
    Extracts text, metadata, and detected structure from a variety of file formats.
    """
    mime_type = document.content_type
    file_name = document.filename
    size = document.size or 0
    
    try:
        # Pass to the Orchestrator for full processing pipeline
        result = await DocumentProcessingOrchestrator.process(
            document.file, 
            file_name, 
            mime_type, 
            size
        )
        return result
    finally:
        document.file.close()

@router.post("/analyze", dependencies=[Depends(verify_api_key)])
async def analyze_document(response: Response, document: UploadFile = File(...)) -> dict:
    """
    God Level AI-powered document analysis pipeline:
    1. Validate file size
    2. Extract text via DocumentProcessingOrchestrator
    3. Send to HybridOrchestrator (Local → API Fallback)
    4. Return structured module definitions with response headers
    """
    # 1. File Size Validation
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(f"File exceeds maximum upload size ({settings.MAX_FILE_SIZE_MB}MB).", status_code=413)

    mime_type = document.content_type
    file_name = document.filename
    file_bytes = await document.read()
    
    logger.info(f"Analyzing document: {file_name} ({mime_type}, {len(file_bytes)} bytes)")
    
    try:
        # 2. Extract text using the real document processing pipeline
        import io
        file_stream = io.BytesIO(file_bytes)
        
        extraction_result = await DocumentProcessingOrchestrator.process(
            file_stream, file_name, mime_type, len(file_bytes)
        )
        
        extracted_text = extraction_result.get("text", "")
        extraction_metadata = extraction_result.get("metadata", {})
        extraction_metadata["format"] = mime_type
        extraction_metadata["fileName"] = file_name
        
        logger.info(
            f"[Stage: Extraction] '{file_name}': "
            f"textLength={len(extracted_text)}, "
            f"documentType={extraction_metadata.get('documentType', 'unknown')}, "
            f"warnings={extraction_result.get('warnings', [])}"
        )
        
        attachments = []
        if not extracted_text or len(extracted_text.strip()) < 50:
            extraction_metadata["needsMultimodal"] = True
            logger.warning(
                f"[Stage: Extraction] '{file_name}': text too short ({len(extracted_text.strip())} chars), "
                f"falling back to multimodal analysis"
            )
            file_b64 = base64.b64encode(file_bytes).decode("utf-8")
            
            if mime_type and mime_type.startswith("image/"):
                attachments.append({
                    "kind": "image",
                    "mimeType": mime_type,
                    "fileName": file_name,
                    "data": file_b64
                })
                extracted_text = f"[Image document: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached image."
            elif mime_type == "application/pdf":
                attachments.append({
                    "kind": "pdf",
                    "mimeType": mime_type,
                    "fileName": file_name,
                    "data": file_b64
                })
                extracted_text = f"[Scanned PDF: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached PDF."
        
        # 3. Hybrid Orchestration (Brain)
        result_data, stats = await hybrid_orchestrator.analyze(
            text=extracted_text, 
            metadata=extraction_metadata, 
            attachments=attachments
        )
        
        modules_count = len(result_data.get("modules", []))
        total_fields = sum(len(m.get("fields", [])) for m in result_data.get("modules", []))
        logger.info(
            f"[Stage: Orchestration] '{file_name}': "
            f"modules={modules_count}, fields={total_fields}, "
            f"tier={stats.tier_used}, model={stats.model_used}"
        )
        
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
            "bundleName": result_data.get("bundleName", file_name.rsplit(".", 1)[0] if "." in file_name else "Document"),
            "modules": result_data.get("modules", []),
            "metadata": extraction_metadata,
            "extractedStructure": result_data.get("extractedStructure", {}),
            "processingStats": result_data.get("processingStats", {
                "tier": stats.tier_used,
                "percentByCode": getattr(stats, 'pct_by_code', 100.0),
                "percentByML": getattr(stats, 'pct_by_ml', 0.0),
                "percentByLLM": getattr(stats, 'pct_by_llm', 0.0),
                "totalForms": getattr(stats, 'total_forms', 0),
                "totalFields": getattr(stats, 'total_fields', 0),
                "confidence": stats.local_confidence,
                "model": stats.model_used,
                "latencyMs": round(stats.api_latency_ms),
            }),
        }
        
    except AIException:
        raise
    except Exception as e:
        logger.error(f"Document analysis failed: {str(e)}", exc_info=True)
        raise AIException(f"Document analysis failed: {str(e)}", status_code=500)
    finally:
        await document.close()
