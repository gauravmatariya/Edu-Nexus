from fastapi import Header, HTTPException, status
from app.core.config import settings


async def verify_api_key(x_api_key: str = Header(None)):
    """Dependency to verify internal API key from Node.js Gateway."""
    # Note: Using AI_ENGINE_API_KEY to match existing config.py
    if not x_api_key or x_api_key != settings.AI_ENGINE_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized AI Backend Access",
        )
    return x_api_key
