import chardet
from typing import BinaryIO, Dict, Any
from app.core.logger import logging
from app.services.document_processing.parsers.base import BaseParser

logger = logging.getLogger("ai_backend.parsers.text")

class TextParser(BaseParser):
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        text = ""
        encoding = "utf-8"
        errors = []
        warnings = []
        
        try:
            file_stream.seek(0)
            raw_data = file_stream.read()
            
            # Detect encoding
            detection = chardet.detect(raw_data)
            encoding = detection.get("encoding") or "utf-8"
            confidence = detection.get("confidence", 0)
            
            if confidence < 0.7:
                warnings.append(f"Low confidence ({confidence:.2f}) in detected encoding '{encoding}'.")
                
            text = raw_data.decode(encoding, errors="replace")
            
            # Normalize line endings
            text = text.replace("\r\n", "\n").replace("\r", "\n")
            
        except Exception as e:
            logger.warning(f"Failed to parse text file '{file_name}': {e}")
            errors.append(f"Text parsing error: {str(e)}")
            text = ""

        stats = self._compute_text_stats(text)
        
        return {
            "text": text,
            "metadata": {
                "detectedEncoding": encoding,
                "wordCount": stats["wordCount"],
                "characterCount": stats["characterCount"]
            },
            "detected_structure": {},
            "warnings": warnings,
            "errors": errors
        }
