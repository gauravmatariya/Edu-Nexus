from fastapi import APIRouter, Depends, HTTPException, status
import httpx
from app.db.connection import db_client
from app.core.config import settings
from app.core.logger import logging

router = APIRouter()
logger = logging.getLogger("ai_backend.health")

@router.get("/health", status_code=status.HTTP_200_OK)
async def health_check():
    """Liveness probe to confirm the service is running."""
    return {"status": "ok", "message": "Python AI Backend is running."}

@router.get("/health/deep", status_code=status.HTTP_200_OK)
async def deep_health_check():
    """Readiness probe to check MongoDB and OpenRouter connectivity."""
    db_status = "ok"
    openrouter_status = "ok"
    errors = []

    # Check MongoDB
    try:
        if db_client.client:
            await db_client.client.admin.command('ping')
        else:
            raise Exception("MongoDB client not initialized.")
    except Exception as e:
        db_status = "error"
        errors.append(f"Database error: {str(e)}")
        logger.error(f"Deep health check failed (MongoDB): {str(e)}")

    # Check OpenRouter
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            headers = {"Authorization": f"Bearer {settings.OPENROUTER_API_KEY}"}
            # Simple GET request to check connectivity, adjust endpoint if needed
            response = await client.get("https://openrouter.ai/api/v1/models", headers=headers)
            response.raise_for_status()
    except Exception as e:
        openrouter_status = "error"
        errors.append(f"OpenRouter error: {str(e)}")
        logger.error(f"Deep health check failed (OpenRouter): {str(e)}")

    if errors:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "status": "error",
                "components": {
                    "database": db_status,
                    "openrouter": openrouter_status
                },
                "errors": errors
            }
        )

    return {
        "status": "ok",
        "components": {
            "database": db_status,
            "openrouter": openrouter_status
        }
    }
