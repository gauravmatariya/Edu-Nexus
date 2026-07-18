from fastapi import APIRouter, Depends, Body, HTTPException, status
from app.core.security import verify_api_key
from app.schemas.autofill_schemas import AutoFillRequest, AutoFillResponse
from app.services.autofill.engine import SmartAutoFillEngine

router = APIRouter()

@router.post("/analyze", response_model=AutoFillResponse, dependencies=[Depends(verify_api_key)])
async def analyze_autofill(request: AutoFillRequest = Body(...)) -> dict:
    """
    Intelligently auto-fills form fields by retrieving data from the Enterprise Knowledge Base.
    """
    if not request.module_id or not request.user_id or not request.fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing required fields: module_id, user_id, or fields"
        )
        
    try:
        result = await SmartAutoFillEngine.process(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AutoFill engine error: {str(e)}"
        )

@router.post("/preview", response_model=AutoFillResponse, dependencies=[Depends(verify_api_key)])
async def preview_autofill(request: AutoFillRequest = Body(...)) -> dict:
    """
    Previews the auto-fill results without making any final commitments.
    Currently acts identical to analyze but could support 'what-if' scenarios.
    """
    if not request.module_id or not request.user_id or not request.fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing required fields: module_id, user_id, or fields"
        )
        
    try:
        result = await SmartAutoFillEngine.process(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AutoFill engine error: {str(e)}"
        )
