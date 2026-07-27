from fastapi import APIRouter, Depends, Body, HTTPException, status
from fastapi.responses import StreamingResponse
from app.core.security import verify_api_key
from app.schemas.intelligence_schemas import ChatRequest, ChatResponse
from app.services.intelligence.chat_engine import ChatEngine
import time

router = APIRouter()
chat_engine = ChatEngine()

@router.post("/message", response_model=ChatResponse, dependencies=[Depends(verify_api_key)])
async def send_message(request: ChatRequest = Body(...)):
    start_time = time.time()
    try:
        response_text = await chat_engine.process_message(request)
        # Note: ChatMessage model is simplified here, real implementation uses full schema
        return {
            "session_id": request.session_id or "new_session",
            "message": {
                "role": "assistant",
                "content": response_text,
                "sources": []
            },
            "processing_time_ms": int((time.time() - start_time) * 1000)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/stream", dependencies=[Depends(verify_api_key)])
async def stream_message(request: ChatRequest = Body(...)):
    try:
        return StreamingResponse(
            chat_engine.stream_response(request),
            media_type="text/event-stream"
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
