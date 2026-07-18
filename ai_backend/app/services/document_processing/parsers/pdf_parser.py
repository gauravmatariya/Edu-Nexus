import fitz  # PyMuPDF
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser
from app.core.exceptions import AIException

logger = logging.getLogger("ai_backend.parsers.pdf")

class PDFParser(BaseParser):
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        text = ""
        pages = 0
        warnings = []
        errors = []
        
        try:
            file_stream.seek(0)
            doc = fitz.open(stream=file_stream.read(), filetype="pdf")
            
            if doc.needs_pass:
                raise AIException(f"PDF '{file_name}' is encrypted and cannot be parsed.", status_code=422)
                
            pages = len(doc)
            for page in doc:
                extracted = page.get_text()
                if extracted:
                    text += extracted + "\n"
                    
        except AIException as e:
            raise e
        except Exception as e:
            logger.warning(f"Failed to extract text natively from '{file_name}': {e}")
            errors.append(f"PDF parsing error: {str(e)}")
            text = ""

        # Validation for scanned PDFs
        is_scanned = not text.strip() or len(text.replace(" ", "")) < 50
        if is_scanned:
            msg = "PDF appears to be scanned. OCR is not implemented in this tier."
            logger.info(f"{msg} File: '{file_name}'")
            warnings.append(msg)
        
        stats = self._compute_text_stats(text)
        
        return {
            "text": text,
            "metadata": {
                "pages": pages,
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"],
                "isScanned": is_scanned
            },
            "warnings": warnings,
            "errors": errors,
            "detected_structure": {}
        }
