from fastapi import Header, HTTPException, status
from app.core.config import settings
import logging

logger = logging.getLogger("ai_backend.security")

async def verify_api_key(x_api_key: str = Header(None)):
    """Dependency to verify internal API key from Node.js Gateway."""
    # Note: Using AI_ENGINE_API_KEY to match existing config.py
    masked_received = f"{x_api_key[:4]}...{x_api_key[-4:]}" if x_api_key and len(x_api_key) > 8 else "***"
    logger.info(f"Received x-api-key header: {masked_received}")
    
    if not x_api_key or x_api_key != settings.AI_ENGINE_API_KEY:
        logger.error(f"Authentication failed. Received key did not match environment AI_ENGINE_API_KEY.")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized AI Backend Access",
        )
    logger.info(f"Authentication successful for internal request.")
    return x_api_key
