import pytest
from io import BytesIO
from app.services.document_processing.parsers.text_parser import parse_text
from app.services.document_processing.main_parser import detect_format

def test_parse_text():
    content = b"This is a text file."
    stream = BytesIO(content)
    result = parse_text(stream, "doc.txt")
    
    assert result["text"] == "This is a text file."
    assert result["metadata"]["format"] == "text"
    assert result["metadata"]["fileName"] == "doc.txt"

def test_detect_format():
    assert detect_format("text/csv", "data.csv") == "spreadsheet"
    assert detect_format("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "data.xlsx") == "spreadsheet"
    assert detect_format("application/pdf", "doc.pdf") == "pdf"
    assert detect_format("image/png", "img.png") == "image"
    assert detect_format("text/plain", "doc.txt") == "text"
    assert detect_format("", "doc.docx") == "docx"
