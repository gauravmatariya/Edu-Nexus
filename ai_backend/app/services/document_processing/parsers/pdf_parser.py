import fitz  # PyMuPDF
from pdf2image import convert_from_bytes
from typing import BinaryIO
from app.core.logging import get_logger
from app.services.document_processing.parsers.image_parser import extract_text_from_image

logger = get_logger("ai_backend.parsers.pdf")

def parse_pdf(file_stream: BinaryIO, file_name: str) -> dict:
    """
    Parse a PDF file, extracting text natively if possible. Falls back to OCR
    for scanned documents.
    
    Args:
        file_stream (BinaryIO): The file-like object containing the PDF data.
        file_name (str): The name of the file.
        
    Returns:
        dict: A dictionary containing the extracted text and metadata.
    """
    text = ""
    pages = 0
    try:
        file_stream.seek(0)
        doc = fitz.open(stream=file_stream.read(), filetype="pdf")
        pages = len(doc)
        for page in doc:
            extracted = page.get_text()
            if extracted:
                text += extracted + "\n"
    except Exception as e:
        logger.warning(f"Failed to extract text natively from '{file_name}': {e}")
        text = ""

    is_scanned = not text.strip() or len(text.replace(" ", "")) < 50
    if is_scanned:
        logger.info(f"PDF '{file_name}' appears to be scanned. Falling back to OCR.")
        try:
            file_stream.seek(0)
            images = convert_from_bytes(file_stream.read(), dpi=200, fmt="jpeg")
            ocr_text = ""
            for img in images:
                ocr_text += extract_text_from_image(img) + "\n"
            text = ocr_text
        except Exception as e:
            logger.warning(f"Failed to perform OCR on PDF '{file_name}': {e}")
        
        text += f'\n\nThis is a scanned PDF document named "{file_name}". The PDF contains {pages} page(s). Please analyze the attached PDF visually and identify ALL: headings, labels, input fields, text areas, checkboxes, radio buttons, dropdown selections, date fields, signature lines, tables, and any other editable or data-entry areas. Create form fields for every editable area you can detect.'
    
    return {
        "text": text,
        "metadata": {
            "format": "pdf",
            "pages": pages,
            "fileName": file_name,
            "needsMultimodal": is_scanned,
            "attachmentKind": "pdf"
        }
    }
