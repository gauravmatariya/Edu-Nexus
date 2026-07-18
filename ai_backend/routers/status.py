from fastapi import APIRouter
import os
from pydantic import BaseModel

router = APIRouter()

class StatusResponse(BaseModel):
    configured: bool
    model: str
    fallbackModels: list[str]
    baseUrl: str
    maxFileSize: int

@router.get("/status", response_model=StatusResponse)
def get_status():
    openrouter_key = os.getenv("OPENROUTER_API_KEY")
    is_configured = bool(openrouter_key and openrouter_key.startswith("sk-or-"))
    
    fallbacks_str = os.getenv("AI_MODEL_FALLBACK", os.getenv("AI_MODEL_FALLBACKS", ""))
    fallbacks = [s.strip() for s in fallbacks_str.split(",") if s.strip()]
    
    return StatusResponse(
        configured=is_configured,
        model=os.getenv("AI_MODEL", "google/gemini-2.0-flash-001"),
        fallbackModels=fallbacks,
        baseUrl=os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
        maxFileSize=50 * 1024 * 1024
    )

@router.get("/test")
async def test_connection():
    openrouter_key = os.getenv("OPENROUTER_API_KEY")
    if not openrouter_key or not openrouter_key.startswith("sk-or-"):
        return {"error": "AI service is not configured."}
    
    # We will import chatCompletion from our openrouter service once it is created
    try:
        from services.openrouter import chat_completion
        
        response_text = await chat_completion(
            "You are a helpful assistant.",
            "Hello! Please respond with a valid JSON object containing a 'message' and the 'model' you are using (which should be Gemini 2.0 Flash Free).",
            {"response_format": {"type": "json_object"}}
        )
        import json
        try:
            parsed = json.loads(response_text)
        except Exception:
            parsed = {"rawText": response_text}
            
        return {"success": True, "response": parsed}
    except Exception as e:
        return {"error": str(e)}
