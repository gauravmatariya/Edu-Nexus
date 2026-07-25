from app.services.ocr.base import OCRProvider
from app.services.ocr.tesseract_provider import TesseractProvider
from app.core.logger import logging

logger = logging.getLogger("ai_backend.ocr.factory")


class OCRFactory:
    """
    Factory pattern to initialize and return the selected OCR Provider.
    """

    @staticmethod
    def get_provider(provider_name: str = "tesseract") -> OCRProvider:
        if provider_name.lower() == "tesseract":
            return TesseractProvider()
        # Fallback to tesseract for now
        logger.warning(
            f"Requested OCR provider '{provider_name}' not found. Falling back to Tesseract."
        )
        return TesseractProvider()
