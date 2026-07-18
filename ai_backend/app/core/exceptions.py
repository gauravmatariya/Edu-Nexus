from fastapi import Request
from fastapi.responses import JSONResponse
from app.core.logger import logging

logger = logging.getLogger("ai_backend.exceptions")

class AIException(Exception):
    def __init__(self, message: str, status_code: int = 500):
        self.message = message
        self.status_code = status_code

async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled exception on {request.url.path}: {str(exc)}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred."}
    )

async def ai_exception_handler(request: Request, exc: AIException):
    logger.warning(f"AI Exception on {request.url.path}: {exc.message}")
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.message, "success": False}
    )
