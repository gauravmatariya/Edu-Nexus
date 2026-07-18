from fastapi import APIRouter, UploadFile, File, HTTPException
from services.document_parser import parse_document
from services.prompt_builder import build_prompt
from services.openrouter import chat_completion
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

@router.post("/analyze")
async def analyze_document(document: UploadFile = File(...)):
    try:
        buffer = await document.read()
        mime_type = document.content_type
        file_name = document.filename
        
        # Parse document
        parsed_result = await parse_document(buffer, file_name, mime_type)
        
        # Build prompt
        prompt_data = build_prompt(parsed_result["text"], parsed_result["metadata"])
        
        # Check if multimodal is needed
        attachments = []
        if parsed_result["metadata"].get("needsMultimodal"):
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
            raise HTTPException(status_code=502, detail="AI returned unexpected results. Please retry.")
            
        if "modules" not in result or not result["modules"]:
            raise HTTPException(status_code=502, detail="AI returned invalid modules array.")
            
        return {
            "success": True,
            "bundleName": result.get("bundleName", "Parsed Document"),
            "modules": result["modules"],
            "metadata": parsed_result["metadata"],
            "extractedStructure": result.get("extractedStructure")
        }
        
    except Exception as e:
        print(f"[Document Route] Error: {str(e)}")
        error_msg = str(e)
        if "OPENROUTER_API_KEY" in error_msg:
            raise HTTPException(status_code=503, detail="AI service not configured.")
        if "authentication failed" in error_msg or "API key" in error_msg:
            raise HTTPException(status_code=401, detail="AI service authentication failed. Check API key.")
        raise HTTPException(status_code=500, detail=str(e))
