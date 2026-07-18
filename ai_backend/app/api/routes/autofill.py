from fastapi import APIRouter, BackgroundTasks
from app.schemas.requests import AnalyzeAutoFillRequest, LearnAutoFillRequest
from app.schemas.responses import AnalyzeAutoFillResponse, LearnAutoFillResponse
from app.services.autofill.autofill_service import analyze_fields, learn_values

router = APIRouter()

@router.post("/analyze", response_model=AnalyzeAutoFillResponse)
async def analyze_autofill(req: AnalyzeAutoFillRequest) -> dict:
    """
    Analyze document form fields against the Institute Knowledge Base.
    
    This endpoint takes a list of raw form fields extracted from a document,
    fuzzy matches them against the Knowledge Base, and returns the filled values
    where matches exceed the confidence threshold.
    """
    result = await analyze_fields(
        req.userId,
        req.instituteId,
        [f.model_dump() for f in req.fields]
    )
    return {
        "success": True,
        **result
    }

async def background_learn_values(user_id, institute_id, module_id, entries):
    try:
        await learn_values(user_id, institute_id, module_id, entries)
    except Exception as e:
        import logging
        logging.getLogger("ai_backend.autofill").error(f"Background learn failed: {e}")

@router.post("/learn", response_model=LearnAutoFillResponse)
async def learn_autofill(req: LearnAutoFillRequest, background_tasks: BackgroundTasks) -> dict:
    """
    Ingest user-filled document data into the Institute Knowledge Base.
    
    This operation runs in the background. It decomposes user inputs, strips PII
    if necessary, and updates standard keys and fuzzy aliases for future auto-filling.
    """
    # Offload the DB learning logic to a background task
    background_tasks.add_task(
        background_learn_values,
        req.userId,
        req.instituteId,
        req.moduleId,
        [f.model_dump() for f in req.entries]
    )
    return {"success": True, "message": "Learning process queued in the background."}
