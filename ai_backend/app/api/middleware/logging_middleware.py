import time
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from app.core.logger import logging

logger = logging.getLogger("ai_backend.api")

class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        start_time = time.time()
        
        # Extract request ID from state (set by RequestIDMiddleware)
        request_id = getattr(request.state, "request_id", None)
        
        # Log request start
        logger.info(
            f"Incoming request: {request.method} {request.url.path}",
            extra={"request_id": request_id}
        )
        
        response = await call_next(request)
        
        process_time = time.time() - start_time
        
        # Log request completion
        logger.info(
            f"Completed request: {request.method} {request.url.path} with status {response.status_code} in {process_time:.4f}s",
            extra={"request_id": request_id, "process_time": process_time}
        )
        
        return response
