import cv2
import numpy as np
import pytesseract
from PIL import Image
from typing import BinaryIO, List, Dict, Any, Tuple
import io

from app.core.logger import logging
from app.services.pipeline.core.parser import CoreParser
from app.services.pipeline.core.models import PipelineContext, DocumentNode, StageResult, LayoutMetadata

logger = logging.getLogger("ai_backend.pipeline.parsers.ocr")

class ImagePreprocessor:
    """Computer Vision pipeline for enhancing scanned documents before OCR."""
    
    @staticmethod
    def process(image_bytes: bytes) -> np.ndarray:
        # Load image from bytes
        nparr = np.frombuffer(image_bytes, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        # 1. Grayscale
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        
        # 2. Deskew (correct rotation)
        coords = np.column_stack(np.where(gray > 0))
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle
            
        if abs(angle) > 0.5:
            (h, w) = gray.shape[:2]
            center = (w // 2, h // 2)
            M = cv2.getRotationMatrix2D(center, angle, 1.0)
            gray = cv2.warpAffine(gray, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
            
        # 3. Denoise
        denoised = cv2.fastNlMeansDenoising(gray, None, 10, 7, 21)
        
        # 4. Adaptive Thresholding (Binarization)
        binary = cv2.adaptiveThreshold(
            denoised, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 11, 2
        )
        
        return binary

class OCRParser(CoreParser):
    """
    Python-first OCR Engine.
    Uses OpenCV for enhancement and pytesseract for exact bounding boxes and confidence scoring.
    """

    def parse(self, file_stream: BinaryIO, context: PipelineContext, result: StageResult) -> PipelineContext:
        try:
            file_stream.seek(0)
            image_bytes = file_stream.read()
            
            if context.root_node is None:
                context.root_node = DocumentNode(node_type="DOCUMENT", text=context.file_name)
                
            page_node = DocumentNode(node_type="PAGE", metadata={"pageNumber": 1})
            
            # 1. Computer Vision Preprocessing
            processed_img_array = ImagePreprocessor.process(image_bytes)
            
            # Convert back to PIL for pytesseract
            pil_img = Image.fromarray(processed_img_array)
            
            # 2. Extract Data (Words, BBoxes, Confidence)
            # Output dict gives: level, page_num, block_num, par_num, line_num, word_num, left, top, width, height, conf, text
            ocr_data = pytesseract.image_to_data(pil_img, output_type=pytesseract.Output.DICT)
            
            n_boxes = len(ocr_data['level'])
            
            # Aggregate confidence
            confidences = [int(ocr_data['conf'][i]) for i in range(n_boxes) if int(ocr_data['conf'][i]) > -1]
            avg_conf = sum(confidences) / len(confidences) if confidences else 0
            result.metadata["ocr_average_confidence"] = avg_conf
            
            if avg_conf < 60:
                result.warnings.append(f"Low OCR confidence ({avg_conf:.1f}%). Multi-modal fallback may be required.")
                
            # 3. Build DocumentNode Tree
            current_line = []
            current_line_y = None
            
            for i in range(n_boxes):
                text = ocr_data['text'][i].strip()
                conf = int(ocr_data['conf'][i])
                
                # Skip empty text or low confidence garbage
                if not text or conf < 10:
                    continue
                    
                x = float(ocr_data['left'][i])
                y = float(ocr_data['top'][i])
                w = float(ocr_data['width'][i])
                h = float(ocr_data['height'][i])
                
                word_node = DocumentNode(
                    node_type="WORD",
                    text=text,
                    layout=LayoutMetadata(page_number=1, x=x, y=y, width=w, height=h),
                    metadata={"confidence": conf}
                )
                
                # Simple line grouping
                if current_line_y is None:
                    current_line_y = y
                    
                if abs(y - current_line_y) > h:  # new line
                    line_node = self._build_line_node(current_line)
                    if line_node:
                        page_node.add_child(line_node)
                    current_line = [word_node]
                    current_line_y = y
                else:
                    current_line.append(word_node)
                    
            if current_line:
                line_node = self._build_line_node(current_line)
                if line_node:
                    page_node.add_child(line_node)
                    
            context.root_node.add_child(page_node)

        except Exception as e:
            logger.error(f"OCRParser failed: {e}", exc_info=True)
            result.errors.append(f"OCR processing error: {str(e)}")
            result.success = False

        return context
        
    def _build_line_node(self, words: List[DocumentNode]) -> DocumentNode:
        if not words:
            return None
            
        text = " ".join([w.text for w in words])
        
        # Calculate bounding box for line
        x0 = min([w.layout.x for w in words])
        y0 = min([w.layout.y for w in words])
        x1 = max([w.layout.x + w.layout.width for w in words])
        y1 = max([w.layout.y + w.layout.height for w in words])
        
        return DocumentNode(
            node_type="PARAGRAPH",  # Modeling lines as minimal paragraphs
            text=text,
            layout=LayoutMetadata(
                page_number=words[0].layout.page_number,
                x=x0, y=y0, width=x1-x0, height=y1-y0
            )
        )
