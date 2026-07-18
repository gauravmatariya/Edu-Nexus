import docx
from typing import BinaryIO
from app.core.logging import get_logger

logger = get_logger("ai_backend.parsers.docx")

def parse_docx(file_stream: BinaryIO, file_name: str) -> dict:
    """
    Parse a Microsoft Word (.docx) file and extract its text content.

    Args:
        file_stream (BinaryIO): The file-like object containing the DOCX data.
        file_name (str): The name of the file being processed.

    Returns:
        dict: A dictionary containing the extracted text and relevant metadata.
    """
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
