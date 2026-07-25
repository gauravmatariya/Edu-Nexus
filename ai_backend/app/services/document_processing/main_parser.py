import asyncio
from typing import BinaryIO
from app.services.document_processing.parsers.pdf_parser import parse_pdf
from app.services.document_processing.parsers.docx_parser import parse_docx
from app.services.document_processing.parsers.spreadsheet_parser import parse_spreadsheet
from app.services.document_processing.parsers.image_parser import parse_image
from app.services.document_processing.parsers.text_parser import parse_text

MAX_TEXT_LENGTH = 200000

SPREADSHEET_MIMES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "text/csv",
    "application/csv",
    "application/vnd.oasis.opendocument.spreadsheet",
    "text/tab-separated-values",
}

PDF_MIMES = {"application/pdf"}

DOCX_MIMES = {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}

IMAGE_MIMES = {
    "image/jpeg", "image/png", "image/jpg", "image/webp",
    "image/gif", "image/bmp", "image/tiff"
}

def detect_format(mime_type: str, file_name: str) -> str:
    """
    Detect the logical format of the uploaded document based on MIME type and extension.
    """
    ext = (file_name or "").split(".")[-1].lower() if "." in (file_name or "") else ""
    if mime_type in SPREADSHEET_MIMES or ext in ["xlsx", "xls", "csv", "ods", "tsv"]:
        return "spreadsheet"
    if mime_type in PDF_MIMES or ext == "pdf":
        return "pdf"
    if mime_type in DOCX_MIMES or ext == "docx":
        return "docx"
    if mime_type in IMAGE_MIMES or ext in ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"]:
        return "image"
    return "text"

async def parse_document(file_stream: BinaryIO, file_name: str, mime_type: str) -> dict:
    """
    Orchestrate the parsing of an uploaded document by delegating to format-specific
    parsers. Executes CPU-bound tasks in a background thread to prevent blocking 
    the FastAPI event loop.
    
    Args:
        file_stream (BinaryIO): The file stream to read from.
        file_name (str): The original filename.
        mime_type (str): The detected MIME type.
        
    Returns:
        dict: The extracted text and unified metadata dictionary.
    """
    format_type = detect_format(mime_type, file_name)
    
    if format_type == "pdf":
        result = await asyncio.to_thread(parse_pdf, file_stream, file_name)
    elif format_type == "docx":
        result = await asyncio.to_thread(parse_docx, file_stream, file_name)
    elif format_type == "spreadsheet":
        result = await asyncio.to_thread(parse_spreadsheet, file_stream, file_name, mime_type)
    elif format_type == "image":
        result = await asyncio.to_thread(parse_image, file_stream, file_name, mime_type)
    else:
        result = await asyncio.to_thread(parse_text, file_stream, file_name)
        
    if len(result["text"]) > MAX_TEXT_LENGTH:
        result["text"] = result["text"][:MAX_TEXT_LENGTH] + "\n\n...[TEXT TRUNCATED DUE TO LENGTH]..."
        result["metadata"]["truncated"] = True
        
    return result
