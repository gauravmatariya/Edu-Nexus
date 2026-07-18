import pytesseract
from PIL import Image
import cv2
import numpy as np
from typing import BinaryIO
from app.core.logging import get_logger

logger = get_logger("ai_backend.parsers.image")

def preprocess_image_for_ocr(image: Image.Image) -> Image.Image:
    """
    Preprocess an image for better OCR accuracy by applying grayscale 
    conversion and adaptive thresholding.
    
    Args:
        image (Image.Image): The PIL image to process.
        
    Returns:
        Image.Image: The processed PIL image.
    """
    # Convert PIL Image to OpenCV format
    open_cv_image = np.array(image.convert('RGB')) 
    open_cv_image = open_cv_image[:, :, ::-1].copy() 

    # Convert to grayscale
    gray = cv2.cvtColor(open_cv_image, cv2.COLOR_BGR2GRAY)
    
    # Adaptive thresholding to handle uneven lighting
    thresh = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 11, 2)
    
    # Convert back to PIL
    return Image.fromarray(thresh)

def extract_text_from_image(image: Image.Image) -> str:
    """
    Extract text from a PIL image using Tesseract OCR.
    
    Args:
        image (Image.Image): The input image.
        
    Returns:
        str: The extracted text.
    """
    try:
        processed_img = preprocess_image_for_ocr(image)
        text = pytesseract.image_to_string(processed_img)
        return text.strip()
    except Exception as e:
        logger.warning(f"OCR failed: {e}")
        return ""

def parse_image(file_stream: BinaryIO, file_name: str, mime_type: str) -> dict:
    """
    Parse an image file, perform OCR, and return the text alongside multimodal hints.
    
    Args:
        file_stream (BinaryIO): The file-like object containing the image data.
        file_name (str): The name of the file.
        mime_type (str): The MIME type of the file.
        
    Returns:
        dict: A dictionary containing the extracted text and metadata for multimodal LLM processing.
    """
    ocr_text = ""
    try:
        file_stream.seek(0)
        image = Image.open(file_stream)
        ocr_text = extract_text_from_image(image)
    except Exception as e:
        logger.warning(f"Failed to perform OCR on image '{file_name}': {e}")
        
    text = ocr_text + f'\n\nThis is an image document named "{file_name}". Please analyze the attached image visually and identify ALL: headings, labels, input fields, text areas, checkboxes, radio buttons, dropdown selections, date fields, signature lines, tables, and any other editable or data-entry areas. Create form fields for every editable area you can detect.'
    
    return {
        "text": text,
        "metadata": {
            "format": "image",
            "fileName": file_name,
            "needsMultimodal": True,
            "attachmentKind": "image"
        }
    }
