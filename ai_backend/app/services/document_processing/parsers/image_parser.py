from PIL import Image
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.image")

class ImageParser(BaseParser):
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        warnings = []
        errors = []
        metadata = {}
        
        try:
            file_stream.seek(0)
            img = Image.open(file_stream)
            img.verify()  # verify format without fully loading memory
            
            metadata = {
                "format": img.format,
                "width": img.width,
                "height": img.height,
                "mode": img.mode,
                "needsMultimodal": True,
                "attachmentKind": "image"
            }
            
            msg = "Image parsed. OCR is disabled in this tier. Use multimodal LLM capability."
            logger.info(f"{msg} File: '{file_name}'")
            warnings.append(msg)
            
        except Exception as e:
            logger.warning(f"Failed to parse image '{file_name}': {e}")
            errors.append(f"Image parsing error: {str(e)}")

        return {
            "text": "[IMAGE - NO TEXT EXTRACTED natively]",
            "metadata": {
                **metadata,
                "wordCount": 0,
                "characterCount": 0
            },
            "detected_structure": {},
            "warnings": warnings,
            "errors": errors
        }
