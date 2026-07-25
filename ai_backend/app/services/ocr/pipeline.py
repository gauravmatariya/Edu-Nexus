import asyncio
import time
from typing import BinaryIO, Dict, Any
import numpy as np
from PIL import Image
import cv2
from pdf2image import convert_from_bytes

from app.core.logger import logging
from app.services.ocr.factory import OCRFactory
from app.services.ocr.preprocessing import ImagePreprocessor
from app.services.ocr.postprocessing import TextPostprocessor
from app.core.exceptions import AIException

logger = logging.getLogger("ai_backend.ocr.pipeline")


class OCRPipeline:
    """
    Orchestrates the full OCR pipeline:
    File -> Preprocessing -> OCR -> Postprocessing -> Response
    """

    @staticmethod
    async def process(
        file_stream: BinaryIO,
        file_name: str,
        mime_type: str,
        provider: str = "tesseract",
    ) -> Dict[str, Any]:
        start_time = time.time()

        file_stream.seek(0)
        raw_bytes = file_stream.read()

        ocr_provider = OCRFactory.get_provider(provider)

        pages_processed = 0
        all_text = []
        all_confidences = []
        all_warnings = []

        try:
            # Determine if PDF or Image
            if mime_type == "application/pdf" or file_name.lower().endswith(".pdf"):
                try:
                    # Convert PDF pages to PIL Images
                    # Using thread because this is CPU bound
                    images = await asyncio.to_thread(
                        convert_from_bytes, raw_bytes, dpi=300, fmt="jpeg"
                    )
                except Exception as e:
                    raise AIException(
                        f"Failed to convert PDF to images (may be encrypted or corrupted): {e}",
                        status_code=422,
                    )
            else:
                try:
                    img = Image.open(file_stream)
                    images = [img]
                except Exception as e:
                    raise AIException(
                        f"Invalid or corrupted image format: {e}", status_code=422
                    )

            pages_processed = len(images)
            if pages_processed == 0:
                raise AIException(
                    "No pages or images found to process.", status_code=422
                )

            # Process each page
            for i, img in enumerate(images):
                # 1. Convert PIL to OpenCV Numpy array
                # PIL is RGB, OpenCV is BGR
                open_cv_image = np.array(img)
                if len(open_cv_image.shape) == 3 and open_cv_image.shape[2] == 3:
                    open_cv_image = open_cv_image[:, :, ::-1].copy()

                # 2. Preprocess
                processed_img = await asyncio.to_thread(
                    ImagePreprocessor.process, open_cv_image
                )

                # 3. OCR Extraction
                ocr_result = await asyncio.to_thread(
                    ocr_provider.extract_text, processed_img
                )

                # 4. Aggregate
                all_text.append(ocr_result.get("text", ""))
                all_confidences.append(ocr_result.get("confidence", 0))

            # 5. Postprocess merged text
            merged_raw_text = "\n\n".join(all_text)
            final_text = await asyncio.to_thread(
                TextPostprocessor.process, merged_raw_text
            )

            avg_confidence = (
                round(sum(all_confidences) / len(all_confidences), 2)
                if all_confidences
                else 0
            )

            if avg_confidence < 40:
                all_warnings.append(
                    "Low overall OCR confidence. The document may be blurry, handwritten, or low resolution."
                )

            process_time = time.time() - start_time

            logger.info(
                f"OCR Pipeline finished for '{file_name}': {pages_processed} pages, "
                f"{process_time:.2f}s, Confidence: {avg_confidence}%"
            )

            return {
                "text": final_text,
                "confidence": avg_confidence,
                "language": "eng",  # Defaulted for now
                "warnings": all_warnings,
                "processingTimeMs": int(process_time * 1000),
                "metadata": {
                    "fileName": file_name,
                    "pages": pages_processed,
                    "provider": ocr_provider.__class__.__name__,
                },
            }

        except AIException as e:
            raise e
        except Exception as e:
            logger.error(f"OCR Pipeline failed unexpectedly for '{file_name}': {e}")
            raise AIException(f"OCR Processing failed: {str(e)}", status_code=500)
