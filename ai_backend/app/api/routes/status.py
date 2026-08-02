from fastapi import APIRouter
from app.db.connection import get_db
from app.services.ai.manager import ai_manager
from app.services.ai.auto_model import auto_model_selector
from app.core.config import settings
from app.schemas.responses import StatusResponse, TestConnectionResponse
import psutil
import time

router = APIRouter()


@router.get("/status")
async def health_check() -> dict:
    """
    Perform a comprehensive health check of the AI backend and its dependencies.

    Checks MongoDB connectivity, OpenRouter API key configuration,
    Tesseract OCR availability, and host system resource usage.

    Returns a dict with `configured: true/false` which the Node.js backend checks
    to determine if the AI service is online.
    """
    health = {
        "status": "ok",
        "service": "ai_backend",
        "configured": False,
        "modelStrategy": settings.AI_MODEL_STRATEGY,
        "selectedModel": settings.DEFAULT_MODEL,
        "localExtractorVersion": "v2",
        "hybridMode": True,
        "modelHealth": auto_model_selector.get_status(),
        "fallbackModels": (
            [m.strip() for m in settings.AI_MODEL_FALLBACKS.split(",") if m.strip()]
            if settings.AI_MODEL_FALLBACKS
            else [settings.AI_MODEL_FALLBACK]
        ),
        "baseUrl": settings.OPENROUTER_BASE_URL,
        "maxFileSize": settings.MAX_UPLOAD_SIZE,
        "components": {},
        "system": {},
    }

    # 1. MongoDB Check
    try:
        db = get_db()
        await db.command("ping")
        health["components"]["mongodb"] = "ok"
    except Exception as e:
        health["components"]["mongodb"] = "error"
        health["status"] = "degraded"

    # 2. AI Provider Check — use manager's is_configured()
    try:
        manager_status = ai_manager.get_status()
        health["configured"] = manager_status["configured"]
        health["components"]["ai_manager"] = manager_status
    except Exception as e:
        health["components"]["ai_manager"] = "error"
        health["status"] = "degraded"

    # 3. Tesseract Check (optional — don't fail if not installed)
    try:
        import pytesseract

        tesseract_version = pytesseract.get_tesseract_version()
        health["components"]["ocr"] = "ok"
    except Exception:
        health["components"]["ocr"] = "not_available"

    # 4. System Stats
    try:
        health["system"]["cpu_percent"] = psutil.cpu_percent(interval=None)
        health["system"]["ram_percent"] = psutil.virtual_memory().percent
        health["system"]["uptime"] = time.time() - psutil.boot_time()
    except Exception:
        pass

    return health


@router.get("/system/providers")
async def provider_health() -> dict:
    """
    Returns the health status of all AI providers.
    """
    return ai_manager.get_status()


@router.get("/test")
async def test_ai_connection() -> dict:
    """
    Test live connectivity to the upstream AI service.

    Returns the success status and message from the connectivity test.
    """
    if not ai_manager.is_configured():
        return {"success": False, "message": "AI Provider is not configured."}

    manager_status = ai_manager.get_status()
    primary = manager_status.get("primary")
    
    if primary == "local":
        return {
            "success": True,
            "message": "Local AI is configured. (Connection test deferred to inference)",
        }
    elif primary == "groq":
        client = ai_manager.groq.get_http_client()
        url = f"{settings.GROQ_BASE_URL}/models"
        key = settings.GROQ_API_KEY.strip().strip("'").strip('"') if settings.GROQ_API_KEY else ""
        name = "Groq"
    else:
        client = ai_manager.openrouter.get_http_client()
        url = f"{settings.OPENROUTER_BASE_URL}/models"
        key = settings.OPENROUTER_API_KEY.strip().strip("'").strip('"') if settings.OPENROUTER_API_KEY else ""
        name = "OpenRouter"

    try:
        response = await client.get(
            url,
            headers={"Authorization": f"Bearer {key}"},
        )
        if response.status_code == 200:
            data = response.json()
            model_count = len(data.get("data", []))
            return {
                "success": True,
                "message": f"Successfully connected to {name} AI. {model_count} models available.",
            }
        return {
            "success": False,
            "message": f"{name} returned {response.status_code}",
        }
    except Exception as e:
        return {
            "success": False,
            "message": f"Failed to connect to {name}: {str(e)}",
        }
