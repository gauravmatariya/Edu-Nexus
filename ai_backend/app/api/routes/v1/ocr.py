from fastapi import APIRouter, UploadFile, File, Depends, Query
from app.core.exceptions import AIException
from app.services.ocr.pipeline import OCRPipeline
from app.core.security import verify_api_key

router = APIRouter()


@router.post("/ocr", dependencies=[Depends(verify_api_key)])
async def ocr_document(
    document: UploadFile = File(...),
    provider: str = Query("tesseract", description="The OCR engine to use"),
) -> dict:
    """
    Enterprise-grade OCR pipeline for images and scanned PDFs.
    """
    mime_type = document.content_type
    file_name = document.filename
    size = document.size or 0

    # 1. Validation for acceptable types (Images + PDF)
    valid_mimes = [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/tiff",
        "image/bmp",
        "image/webp",
    ]
    if mime_type not in valid_mimes and not file_name.lower().endswith(
        (".pdf", ".png", ".jpg", ".jpeg", ".tiff", ".bmp")
    ):
        raise AIException(
            "Unsupported file format for OCR. Please provide an Image or PDF.",
            status_code=415,
        )

    # 2. Size limit validation for OCR (OCR is very memory intensive)
    # We restrict to 25MB for OCR specifically
    if size > (25 * 1024 * 1024):
        raise AIException(
            "File exceeds maximum OCR upload size of 25MB.", status_code=413
        )

    try:
        # Pass to the Orchestrator for full processing pipeline
        result = await OCRPipeline.process(
            document.file, file_name, mime_type, provider
        )
        return result
    finally:
        document.file.close()
