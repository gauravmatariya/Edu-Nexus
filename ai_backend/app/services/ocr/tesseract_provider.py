import pytesseract
import numpy as np
import pandas as pd
from typing import Dict, Any
from app.services.ocr.base import OCRProvider
from app.core.logger import logging

logger = logging.getLogger("ai_backend.ocr.tesseract")


class TesseractProvider(OCRProvider):
    def extract_text(
        self, image_array: np.ndarray, lang: str = "eng"
    ) -> Dict[str, Any]:
        """
        Executes Tesseract OCR on a preprocessed NumPy image array.
        """
        try:
            # We use image_to_data to extract word-level confidence and bounding boxes
            # output_type=Output.DATAFRAME is very convenient but we'll parse dict to avoid hard pandas dependency if it breaks
            data = pytesseract.image_to_data(
                image_array, lang=lang, output_type=pytesseract.Output.DICT
            )

            words = []
            lines = []
            confidences = []

            n_boxes = len(data["level"])
            current_line = []

            for i in range(n_boxes):
                text = str(data["text"][i]).strip()
                conf = int(data["conf"][i])

                if conf != -1 and text:
                    word_info = {
                        "text": text,
                        "confidence": conf,
                        "box": [
                            data["left"][i],
                            data["top"][i],
                            data["width"][i],
                            data["height"][i],
                        ],
                    }
                    words.append(word_info)
                    current_line.append(text)
                    confidences.append(conf)

                # New line detection based on block/par/line/word structure
                # This is simplified: if next word is on a new line index or block, join the current line
                if i < n_boxes - 1 and data["line_num"][i] != data["line_num"][i + 1]:
                    if current_line:
                        lines.append(" ".join(current_line))
                        current_line = []

            # Catch the last line
            if current_line:
                lines.append(" ".join(current_line))

            raw_text = "\n".join(lines)
            avg_conf = sum(confidences) / len(confidences) if confidences else 0.0

            return {
                "text": raw_text,
                "confidence": round(avg_conf, 2),
                "language": lang,
                "words": words,
                "lines": lines,
            }

        except Exception as e:
            logger.error(f"Tesseract OCR failed: {e}")
            raise
