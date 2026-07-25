from fastapi import Request, HTTPException
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse


class PayloadLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_upload_size: int = 50 * 1024 * 1024):  # 50 MB
        super().__init__(app)
        self.max_upload_size = max_upload_size

    async def dispatch(self, request: Request, call_next):
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                length = int(content_length)
                if length > self.max_upload_size:
                    return JSONResponse(
                        status_code=413,
                        content={
                            "success": False,
                            "error": "Payload too large. Maximum size is 50MB.",
                        },
                    )
            except ValueError:
                pass

        response = await call_next(request)
        return response
