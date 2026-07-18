from fastapi import APIRouter
from app.database.mongodb import get_db
from app.services.ai.openrouter import get_http_client
from app.core.config import settings
import psutil
import pytesseract
import time

router = APIRouter()

@router.get("/status")
async def health_check():
    health = {
        "status": "ok", 
        "service": "ai_backend",
        "components": {},
        "system": {}
    }
    
    # 1. MongoDB Check
    try:
        db = get_db()
        await db.command("ping")
        health["components"]["mongodb"] = "ok"
    except Exception as e:
        health["components"]["mongodb"] = "error"
        health["status"] = "degraded"
        
    # 2. OpenRouter Check
    try:
        client = get_http_client()
        # We just check connectivity to the base URL or simply that client is initialized
        if settings.OPENROUTER_API_KEY:
            health["components"]["openrouter"] = "configured"
        else:
            health["components"]["openrouter"] = "missing_key"
            health["status"] = "degraded"
    except Exception as e:
        health["components"]["openrouter"] = "error"
        health["status"] = "degraded"
        
    # 3. Tesseract Check
    try:
        tesseract_version = pytesseract.get_tesseract_version()
        health["components"]["ocr"] = "ok"
    except Exception as e:
        health["components"]["ocr"] = "missing"
        
    # 4. System Stats
    try:
        health["system"]["cpu_percent"] = psutil.cpu_percent(interval=None)
        health["system"]["ram_percent"] = psutil.virtual_memory().percent
        health["system"]["uptime"] = time.time() - psutil.boot_time()
    except Exception:
        pass
        
    return health

@router.get("/test")
async def test_ai_connection():
    # Simple check to verify connectivity to OpenRouter
    client = get_http_client()
    try:
        # Pinging OpenRouter to see if it responds
        response = await client.get(f"{settings.OPENROUTER_BASE_URL}/models")
        if response.status_code == 200:
            return {"success": True, "message": "Successfully connected to OpenRouter AI"}
        return {"success": False, "message": f"OpenRouter returned {response.status_code}"}
    except Exception as e:
        return {"success": False, "message": f"Failed to connect to OpenRouter: {str(e)}"}
