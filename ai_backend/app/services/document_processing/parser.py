import io
import docx
import pandas as pd
import fitz  # PyMuPDF
import pytesseract
from pdf2image import convert_from_bytes
from PIL import Image
import cv2
import numpy as np
from app.core.logging import get_logger

logger = get_logger("ai_backend.parser")

MAX_TEXT_LENGTH = 80000

SPREADSHEET_MIMES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "text/csv",
    "application/csv",
    "application/vnd.oasis.opendocument.spreadsheet",
    "text/tab-separated-values",
}

PDF_MIMES = {"application/pdf"}

DOCX_MIMES = {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}

IMAGE_MIMES = {
    "image/jpeg", "image/png", "image/jpg", "image/webp",
    "image/gif", "image/bmp", "image/tiff"
}

def detect_format(mime_type: str, file_name: str) -> str:
    ext = (file_name or "").split(".")[-1].lower() if "." in (file_name or "") else ""
    if mime_type in SPREADSHEET_MIMES or ext in ["xlsx", "xls", "csv", "ods", "tsv"]:
        return "spreadsheet"
    if mime_type in PDF_MIMES or ext == "pdf":
        return "pdf"
    if mime_type in DOCX_MIMES or ext == "docx":
        return "docx"
    if mime_type in IMAGE_MIMES or ext in ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"]:
        return "image"
    return "text"

def preprocess_image_for_ocr(image: Image.Image) -> Image.Image:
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
    try:
        processed_img = preprocess_image_for_ocr(image)
        text = pytesseract.image_to_string(processed_img)
        return text.strip()
    except Exception as e:
        logger.warning(f"OCR failed: {e}")
        return ""

def parse_pdf(file_stream, file_name: str) -> dict:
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

def parse_docx(file_stream, file_name: str) -> dict:
    try:
        file_stream.seek(0)
        doc = docx.Document(file_stream)
        text = "\n".join([paragraph.text for paragraph in doc.paragraphs])
        return {
            "text": text,
            "metadata": {
                "format": "docx",
                "paragraphs": len(doc.paragraphs),
                "fileName": file_name
            }
        }
    except Exception as e:
        logger.warning(f"Failed to parse '{file_name}': {e}")
        return {
            "text": f"Error parsing DOCX file: {str(e)}",
            "metadata": {"format": "docx", "paragraphs": 0, "fileName": file_name, "error": True}
        }

def parse_spreadsheet(file_stream, file_name: str, mime_type: str) -> dict:
    try:
        parts = []
        total_rows = 0
        file_stream.seek(0)
        
        if "csv" in mime_type.lower() or file_name.lower().endswith(".csv"):
            df = pd.read_csv(file_stream)
            df.dropna(how="all", inplace=True)
            df.dropna(axis=1, how="all", inplace=True)
            
            if not df.empty:
                parts.append(f"\n=== CSV DATA ===")
                parts.append(f"Columns: {' | '.join([str(c) for c in df.columns])}")
                parts.append(f"Total rows: {len(df)}")
                
                sample_df = df.head(50)
                for _, row in sample_df.iterrows():
                    parts.append(" | ".join([str(c)[:160] for c in row]))
                    
                total_rows = len(df)
            
            return {
                "text": "\n".join(parts),
                "metadata": {"format": "spreadsheet", "sheets": 1, "totalRows": total_rows, "fileName": file_name}
            }
        else:
            xls = pd.ExcelFile(file_stream)
            for sheet_name in xls.sheet_names:
                df = pd.read_excel(xls, sheet_name=sheet_name)
                df.dropna(how="all", inplace=True)
                df.dropna(axis=1, how="all", inplace=True)
                
                if df.empty:
                    continue
                    
                parts.append(f"\n=== SHEET: {sheet_name} ===")
                parts.append(f"Columns: {' | '.join([str(c) for c in df.columns])}")
                parts.append(f"Total rows: {len(df)}")
                
                sample_df = df.head(50)
                for _, row in sample_df.iterrows():
                    parts.append(" | ".join([str(c)[:160] for c in row]))
                    
                total_rows += len(df)
            
            return {
                "text": "\n".join(parts),
                "metadata": {"format": "spreadsheet", "sheets": len(xls.sheet_names), "totalRows": total_rows, "fileName": file_name}
            }
            
    except Exception as e:
        logger.warning(f"Error parsing spreadsheet '{file_name}': {e}")
        return {
            "text": f"Error parsing spreadsheet: {str(e)}",
            "metadata": {"format": "spreadsheet", "error": str(e), "fileName": file_name}
        }

def parse_image(file_stream, file_name: str, mime_type: str) -> dict:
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

def parse_text(file_stream, file_name: str) -> dict:
    file_stream.seek(0)
    text = file_stream.read().decode("utf-8", errors="ignore")
    return {
        "text": text,
        "metadata": {
            "format": "text",
            "fileName": file_name
        }
    }

async def parse_document(file_stream, file_name: str, mime_type: str) -> dict:
    import asyncio
    format_type = detect_format(mime_type, file_name)
    
    if format_type == "pdf":
        result = await asyncio.to_thread(parse_pdf, file_stream, file_name)
    elif format_type == "docx":
        result = await asyncio.to_thread(parse_docx, file_stream, file_name)
    elif format_type == "spreadsheet":
        result = await asyncio.to_thread(parse_spreadsheet, file_stream, file_name, mime_type)
    elif format_type == "image":
        result = await asyncio.to_thread(parse_image, file_stream, file_name, mime_type)
    else:
        result = await asyncio.to_thread(parse_text, file_stream, file_name)
        
    if len(result["text"]) > MAX_TEXT_LENGTH:
        result["text"] = result["text"][:MAX_TEXT_LENGTH] + "\n\n...[TEXT TRUNCATED DUE TO LENGTH]..."
        result["metadata"]["truncated"] = True
        
    return result
