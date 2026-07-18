from fastapi import APIRouter
from app.schemas.requests import AnalyzeAutoFillRequest, LearnAutoFillRequest
from app.services.autofill.autofill_service import analyze_fields, learn_values

router = APIRouter()

@router.post("/analyze")
async def analyze_autofill(req: AnalyzeAutoFillRequest):
    result = await analyze_fields(
        req.userId,
        req.instituteId,
        [f.model_dump() for f in req.fields]
    )
    return {
        "success": True,
        **result
    }

@router.post("/learn")
async def learn_autofill(req: LearnAutoFillRequest):
    result = await learn_values(
        req.userId,
        req.instituteId,
        req.moduleId,
        [f.model_dump() for f in req.entries]
    )
    return result
