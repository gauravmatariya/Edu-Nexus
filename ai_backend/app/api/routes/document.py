from fastapi import APIRouter, UploadFile, File
from app.core.exceptions import AIException
from app.services.document_processing.main_parser import parse_document
from app.services.ai.prompt_builder import build_prompt
from app.services.ai.openrouter import chat_completion
from app.core.config import settings
from app.schemas.responses import AnalyzeDocumentResponse
import json
import base64

router = APIRouter()

def clean_json_response(text: str) -> str:
    text = text.strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()

@router.post("/analyze", response_model=AnalyzeDocumentResponse)
async def analyze_document(document: UploadFile = File(...)) -> dict:
    """
    Intelligently parse and extract modules from an uploaded document.
    
    This endpoint parses various document types (PDF, Word, Excel, Images),
    extracts the raw text and metadata, and leverages the OpenRouter LLM 
    to extract structured form fields and document schema mapping.
    
    Args:
        document (UploadFile): The file to analyze (max 50MB).
        
    Returns:
        AnalyzeDocumentResponse: The structured modules and fields extracted.
    """
    # Validate file size
    if document.size and document.size > settings.MAX_UPLOAD_SIZE:
        raise AIException("File exceeds maximum upload size (50MB).", status_code=413)

    mime_type = document.content_type
    file_name = document.filename
    
    try:
        # Parse document via file stream (SpooledTemporaryFile)
        parsed_result = await parse_document(document.file, file_name, mime_type)
        
        # Build prompt
        prompt_data = build_prompt(parsed_result["text"], parsed_result["metadata"])
        
        # Check if multimodal is needed
        attachments = []
        if parsed_result["metadata"].get("needsMultimodal"):
            document.file.seek(0)
            buffer = document.file.read()
            attachments.append({
                "kind": parsed_result["metadata"].get("attachmentKind", "file"),
                "mimeType": mime_type,
                "data": base64.b64encode(buffer).decode('utf-8'),
                "fileName": file_name
            })
            
        # Call LLM
        response_text = await chat_completion(
            prompt_data["systemPrompt"],
            prompt_data["userMessage"],
            {"attachments": attachments, "response_format": {"type": "json_object"}}
        )
        
        # Parse response
        clean_text = clean_json_response(response_text)
        try:
            result = json.loads(clean_text)
        except Exception:
            raise AIException("AI returned unexpected results. Please retry.", status_code=502)
            
        if "modules" not in result or not result["modules"]:
            raise AIException("AI returned invalid modules array.", status_code=502)
            
        return {
            "success": True,
            "bundleName": result.get("bundleName", "Parsed Document"),
            "modules": result["modules"],
            "metadata": parsed_result["metadata"],
            "extractedStructure": result.get("extractedStructure")
        }
    finally:
        document.file.close()
