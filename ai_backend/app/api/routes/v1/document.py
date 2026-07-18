from fastapi import APIRouter, UploadFile, File, Depends
from app.core.exceptions import AIException
from app.services.ai.openrouter import openrouter
from app.services.document_processing.factory import DocumentProcessingOrchestrator
from app.core.config import settings
from app.schemas.responses import AnalyzeDocumentResponse
from app.core.security import verify_api_key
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

@router.post("/parse", dependencies=[Depends(verify_api_key)])
async def parse_document(document: UploadFile = File(...)) -> dict:
    """
    Production-ready document processing pipeline.
    Extracts text, metadata, and detected structure from a variety of file formats.
    """
    mime_type = document.content_type
    file_name = document.filename
    size = document.size or 0
    
    try:
        # Pass to the Orchestrator for full processing pipeline
        result = await DocumentProcessingOrchestrator.process(
            document.file, 
            file_name, 
            mime_type, 
            size
        )
        return result
    finally:
        document.file.close()

@router.post("/analyze", response_model=AnalyzeDocumentResponse, dependencies=[Depends(verify_api_key)])
async def analyze_document(document: UploadFile = File(...)) -> dict:
    """
    Intelligently parse and extract modules from an uploaded document.
    (Note: OCR is currently mocked. This tests the OpenRouter LLM pipeline.)
    """
    # 1. File Size Validation
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(f"File exceeds maximum upload size ({settings.MAX_FILE_SIZE_MB}MB).", status_code=413)

    mime_type = document.content_type
    file_name = document.filename
    
    try:
        # MOCK OCR EXTRACTION (To be implemented properly in future task)
        # We assume the document contains basic tabular data for testing the LLM.
        mock_text = "MOCK PARSED TEXT: This document contains a student list with Name and GPA."
        mock_metadata = {"pages": 1, "format": mime_type}
        
        # 2. Build Prompt (Mocked inline since prompt_builder isn't fully migrated yet)
        system_prompt = "You are an AI that extracts form structures. Return strict JSON."
        user_message = f"Extract a module layout from this text. Respond ONLY with JSON containing a 'modules' array. Text: {mock_text}"
        
        # 3. Call OpenRouter
        response_text = await openrouter.chat_completion(
            system_prompt,
            user_message,
            {"response_format": {"type": "json_object"}}
        )
        
        # 4. Parse response
        clean_text = clean_json_response(response_text)
        try:
            result = json.loads(clean_text)
        except Exception:
            raise AIException("AI returned unexpected results. Please retry.", status_code=502)
            
        if "modules" not in result or not result["modules"]:
            # Fallback to an empty schema if the LLM hallucinated, though we could raise an error.
            result["modules"] = []
            
        return {
            "success": True,
            "bundleName": result.get("bundleName", "Parsed Document"),
            "modules": result["modules"],
            "metadata": mock_metadata,
            "extractedStructure": result.get("extractedStructure")
        }
    finally:
        document.file.close()
