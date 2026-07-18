from abc import ABC, abstractmethod
from typing import BinaryIO, Dict, Any

class BaseParser(ABC):
    """
    Abstract Base Class for all document format parsers.
    Forces standard structure for text extraction and metadata gathering.
    """

    @abstractmethod
    def parse(self, file_stream: BinaryIO, file_name: str, mime_type: str) -> Dict[str, Any]:
        """
        Extract text, structure, and metadata from the document stream.

        Args:
            file_stream (BinaryIO): The binary file stream.
            file_name (str): Original filename.
            mime_type (str): MIME type of the document.

        Returns:
            dict: {
                "text": str,
                "metadata": dict,
                "warnings": list,
                "errors": list,
                "detected_structure": dict
            }
        """
        pass

    def _compute_text_stats(self, text: str) -> dict:
        """
        Helper method to compute common text statistics.
        """
        if not text:
            return {"wordCount": 0, "characterCount": 0}
        
        words = len(text.split())
        chars = len(text)
        return {"wordCount": words, "characterCount": chars}
