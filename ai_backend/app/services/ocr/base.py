from abc import ABC, abstractmethod
from typing import Dict, Any, Optional
import numpy as np


class OCRProvider(ABC):
    """
    Abstract Base Class for OCR providers.
    Ensures any OCR engine (Tesseract, EasyOCR, Google Vision) complies with standard output.
    """

    @abstractmethod
    def extract_text(
        self, image_array: np.ndarray, lang: str = "eng"
    ) -> Dict[str, Any]:
        """
        Extract text and metadata from a preprocessed image array.

        Args:
            image_array (np.ndarray): The OpenCV preprocessed image array.
            lang (str): Language hint for the OCR engine.

        Returns:
            dict: {
                "text": str,
                "confidence": float,
                "language": str,
                "words": list,
                "lines": list
            }
        """
        pass
