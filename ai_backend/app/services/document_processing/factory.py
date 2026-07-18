import asyncio
import time
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.validation import FileIntegrityValidator
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.document_processing")

class DocumentTypeDetector:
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

    @classmethod
    def detect(cls, mime_type: str, file_name: str) -> str:
        ext = (file_name or "").split(".")[-1].lower() if "." in (file_name or "") else ""
        if mime_type in cls.SPREADSHEET_MIMES or ext in ["xlsx", "xls", "csv", "ods", "tsv"]:
            return "spreadsheet"
        if mime_type in cls.PDF_MIMES or ext == "pdf":
            return "pdf"
        if mime_type in cls.DOCX_MIMES or ext in ["docx", "doc"]:
            return "docx"
        if mime_type in cls.IMAGE_MIMES or ext in ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"]:
            return "image"
        return "text"


class ParserFactory:
    @staticmethod
    def get_parser(format_type: str) -> BaseParser:
        # Import dynamically to avoid circular dependencies if parsers import this
        if format_type == "pdf":
            from app.services.document_processing.parsers.pdf_parser import PDFParser
            return PDFParser()
        elif format_type == "docx":
            from app.services.document_processing.parsers.docx_parser import DOCXParser
            return DOCXParser()
        elif format_type == "spreadsheet":
            from app.services.document_processing.parsers.spreadsheet_parser import SpreadsheetParser
            return SpreadsheetParser()
        elif format_type == "image":
            from app.services.document_processing.parsers.image_parser import ImageParser
            return ImageParser()
        else:
            from app.services.document_processing.parsers.text_parser import TextParser
            return TextParser()


class DocumentProcessingOrchestrator:
    @staticmethod
    async def process(file_stream: BinaryIO, file_name: str, mime_type: str, size: int = 0) -> Dict[str, Any]:
        start_time = time.time()
        
        # 1. Validation
        FileIntegrityValidator.validate(file_stream, file_name, size)
        
        # 2. Type Detection
        format_type = DocumentTypeDetector.detect(mime_type, file_name)
        
        # 3. Factory Dispatch
        parser = ParserFactory.get_parser(format_type)
        logger.info(f"Dispatching to {parser.__class__.__name__} for file '{file_name}' ({format_type})")
        
        # 4. Parsing (offload to thread to prevent blocking event loop)
        result = await asyncio.to_thread(parser.parse, file_stream, file_name, mime_type)
        
        # 5. Build standard payload
        process_time = time.time() - start_time
        
        metadata = {
            "fileName": file_name,
            "mimeType": mime_type,
            "fileSize": size,
            "documentType": format_type,
            "extractionStatus": "success",
            **result.get("metadata", {})
        }
        
        logger.info(
            f"Processed '{file_name}' in {process_time:.2f}s | "
            f"Parser Used: {parser.__class__.__name__} | File Size: {size} bytes"
        )
        
        return {
            "metadata": metadata,
            "text": result.get("text", ""),
            "detectedStructure": result.get("detected_structure", {}),
            "warnings": result.get("warnings", []),
            "errors": result.get("errors", []),
            "processingTimeMs": int(process_time * 1000)
        }
