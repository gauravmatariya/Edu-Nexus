import io
import pdfplumber
import docx
import openpyxl
import csv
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

def parse_pdf(buffer: bytes, file_name: str) -> dict:
    text = ""
    pages = 0
    try:
        with pdfplumber.open(io.BytesIO(buffer)) as pdf:
            pages = len(pdf.pages)
            for page in pdf.pages:
                extracted = page.extract_text()
                if extracted:
                    text += extracted + "\n"
    except Exception as e:
        logger.warning(f"Failed to extract text natively from '{file_name}': {e}")
        text = ""

    is_scanned = not text.strip() or len(text.replace(" ", "")) < 50
    if is_scanned:
        text = f'This is a scanned PDF document named "{file_name}". The PDF contains {pages} page(s) but has little or no extractable text — it is likely a scanned image of a form or document. Please analyze the attached PDF visually and identify ALL: headings, labels, input fields, text areas, checkboxes, radio buttons, dropdown selections, date fields, signature lines, tables, and any other editable or data-entry areas. Create form fields for every editable area you can detect.'
    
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

def parse_docx(buffer: bytes, file_name: str) -> dict:
    try:
        doc = docx.Document(io.BytesIO(buffer))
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

def parse_spreadsheet(buffer: bytes, file_name: str, mime_type: str) -> dict:
    parts = []
    total_rows = 0
    
    if "csv" in mime_type.lower() or file_name.lower().endswith(".csv"):
        decoded = buffer.decode("utf-8", errors="ignore")
        reader = csv.reader(io.StringIO(decoded))
        rows = list(reader)
        if rows:
            parts.append(f"\n=== CSV DATA ===")
            headers = [str(c).strip() for c in rows[0]]
            parts.append(f"Columns: {' | '.join(headers)}")
            parts.append(f"Total rows: {len(rows)-1}")
            for row in rows[:50]:
                parts.append(" | ".join([str(c)[:160] for c in row]))
            total_rows = max(len(rows)-1, 0)
        return {
            "text": "\n".join(parts),
            "metadata": {"format": "spreadsheet", "sheets": 1, "totalRows": total_rows, "fileName": file_name}
        }

    try:
        wb = openpyxl.load_workbook(io.BytesIO(buffer), data_only=True)
        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            parts.append(f"\n=== SHEET: {sheet_name} ===")
            row_count = 0
            for i, row in enumerate(sheet.iter_rows(values_only=True)):
                if not any(row): continue
                if row_count == 0:
                    headers = [str(c or f"Column {j+1}").strip() for j, c in enumerate(row)]
                    parts.append(f"Columns: {' | '.join(headers)}")
                    parts.append("Table layout sample:")
                if row_count < 50:
                    parts.append(" | ".join([str(c)[:160] if c is not None else "" for c in row]))
                row_count += 1
            parts.insert(-min(row_count, 50)-1, f"Total rows: {max(row_count-1, 0)}")
            total_rows += max(row_count-1, 0)
        
        return {
            "text": "\n".join(parts),
            "metadata": {"format": "spreadsheet", "sheets": len(wb.sheetnames), "totalRows": total_rows, "fileName": file_name}
        }
    except Exception as e:
        logger.warning(f"Error parsing spreadsheet '{file_name}': {e}")
        return {
            "text": f"Error parsing spreadsheet: {str(e)}",
            "metadata": {"format": "spreadsheet", "error": str(e), "fileName": file_name}
        }

def parse_image(file_name: str, mime_type: str) -> dict:
    return {
        "text": f'This is an image document named "{file_name}". Please analyze the attached image visually and identify ALL: headings, labels, input fields, text areas, checkboxes, radio buttons, dropdown selections, date fields, signature lines, tables, and any other editable or data-entry areas. Create form fields for every editable area you can detect.',
        "metadata": {
            "format": "image",
            "fileName": file_name,
            "needsMultimodal": True,
            "attachmentKind": "image"
        }
    }

def parse_text(buffer: bytes, file_name: str) -> dict:
    text = buffer.decode("utf-8", errors="ignore")
    return {
        "text": text,
        "metadata": {
            "format": "text",
            "fileName": file_name
        }
    }

async def parse_document(buffer: bytes, file_name: str, mime_type: str) -> dict:
    format_type = detect_format(mime_type, file_name)
    
    if format_type == "pdf":
        result = parse_pdf(buffer, file_name)
    elif format_type == "docx":
        result = parse_docx(buffer, file_name)
    elif format_type == "spreadsheet":
        result = parse_spreadsheet(buffer, file_name, mime_type)
    elif format_type == "image":
        result = parse_image(file_name, mime_type)
    else:
        result = parse_text(buffer, file_name)
        
    if len(result["text"]) > MAX_TEXT_LENGTH:
        result["text"] = result["text"][:MAX_TEXT_LENGTH] + "\n\n...[TEXT TRUNCATED DUE TO LENGTH]..."
        result["metadata"]["truncated"] = True
        
    return result
