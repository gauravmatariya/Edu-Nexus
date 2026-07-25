import time
from fastapi import Request
from app.core.logging import get_logger

logger = get_logger("ai_backend.request")


async def log_requests(request: Request, call_next):
    start_time = time.time()
    try:
        response = await call_next(request)
        process_time = (time.time() - start_time) * 1000
        logger.info(
            f"Method: {request.method} Path: {request.url.path} Status: {response.status_code} Duration: {process_time:.2f}ms"
        )
        return response
    except Exception as e:
        process_time = (time.time() - start_time) * 1000
        logger.error(
            f"Method: {request.method} Path: {request.url.path} Error: {str(e)} Duration: {process_time:.2f}ms"
        )
        raise e
