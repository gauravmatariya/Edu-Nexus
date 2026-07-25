import time
from fastapi import APIRouter, Depends, Body, HTTPException, status
from app.core.security import verify_api_key
from app.db.connection import get_db
from app.schemas.autofill_schemas import (
    AutoFillRequest,
    AutoFillResponse,
    AutoFillApproveRequest,
    AutoFillApproveResponse,
)
from app.services.autofill.engine import SmartAutoFillEngine, AutoFillLearningEngine

router = APIRouter()


@router.post(
    "/analyze", response_model=AutoFillResponse, dependencies=[Depends(verify_api_key)]
)
async def analyze_autofill(request: AutoFillRequest = Body(...)) -> dict:
    """
    7-Priority Auto Fill Intelligence Engine.
    Populates fields via: Exact Knowledge → Historical → Alias →
    Rule-Based → ML Prediction → Semantic Search → LLM Fallback (gated).
    """
    if not request.module_id or not request.user_id or not request.fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing required fields: module_id, user_id, or fields",
        )
    try:
        result = await SmartAutoFillEngine.process(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AutoFill engine error: {str(e)}")


@router.post(
    "/preview", response_model=AutoFillResponse, dependencies=[Depends(verify_api_key)]
)
async def preview_autofill(request: AutoFillRequest = Body(...)) -> dict:
    """
    Previews the auto-fill results without committing any knowledge learning.
    """
    if not request.module_id or not request.user_id or not request.fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing required fields: module_id, user_id, or fields",
        )
    try:
        result = await SmartAutoFillEngine.process(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AutoFill preview error: {str(e)}")


@router.post(
    "/approve",
    response_model=AutoFillApproveResponse,
    dependencies=[Depends(verify_api_key)],
)
async def approve_autofill(request: AutoFillApproveRequest = Body(...)) -> dict:
    """
    Phase 6 Approval Loop: When an admin approves auto-filled data,
    confirmed mappings are fed back into the Knowledge Brain as verified records.
    Rejected mappings are logged to prevent future mismatches.
    """
    start = time.time()
    try:
        db = get_db()

        # Learn from approved fields
        learned = await AutoFillLearningEngine.learn_approved(
            db, request.user_id, request.institute_id, request.approved_fields
        )

        # Register rejections (prevents future alias misuse)
        for rejected in request.rejected_fields:
            AutoFillLearningEngine.register_rejection(
                rejected.get("name", ""), rejected.get("resolution_path", "")
            )

        processing_time = int((time.time() - start) * 1000)
        return {
            "success": True,
            "learned_count": learned,
            "rejected_count": len(request.rejected_fields),
            "message": f"Learned {learned} new knowledge entries. Rejected {len(request.rejected_fields)} mappings.",
            "processing_time_ms": processing_time,
        }
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"AutoFill approval error: {str(e)}"
        )
