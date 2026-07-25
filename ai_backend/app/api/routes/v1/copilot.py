from fastapi import APIRouter, Depends, Body, HTTPException, status
from datetime import datetime, timezone
from app.core.security import verify_api_key
from app.schemas.copilot_schemas import (
    CopilotContext,
    CopilotResponse,
    CopilotStatusResponse,
)
from app.services.copilot.engine import CopilotEngine

router = APIRouter()


@router.post(
    "/recommendations",
    response_model=CopilotResponse,
    dependencies=[Depends(verify_api_key)],
)
async def get_recommendations(context: CopilotContext = Body(...)) -> dict:
    try:
        result = await CopilotEngine.analyze(context)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/analyze", response_model=CopilotResponse, dependencies=[Depends(verify_api_key)]
)
async def trigger_analysis(context: CopilotContext = Body(...)) -> dict:
    # Works same as recommendations for now, but could be backgrounded in future
    try:
        result = await CopilotEngine.analyze(context)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/status",
    response_model=CopilotStatusResponse,
    dependencies=[Depends(verify_api_key)],
)
async def get_status() -> dict:
    return {
        "success": True,
        "status": "online",
        "last_analyzed": datetime.now(timezone.utc).isoformat(),
        "processing_time_ms": 0,
    }
