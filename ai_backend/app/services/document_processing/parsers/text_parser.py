from typing import BinaryIO

def parse_text(file_stream: BinaryIO, file_name: str) -> dict:
    """
    Parse a plain text file.
    
    Args:
        file_stream (BinaryIO): The file-like object containing text data.
        file_name (str): The name of the file.
        
    Returns:
        dict: A dictionary containing the raw text and metadata.
    """
    file_stream.seek(0)
    text = file_stream.read().decode("utf-8", errors="ignore")
    return {
        "text": text,
        "metadata": {
            "format": "text",
            "fileName": file_name
        }
    }
