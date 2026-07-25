from fastapi import APIRouter, Depends, Body
from app.core.security import verify_api_key
from app.schemas.module_schemas import ModuleDetectRequest, ModuleDetectResponse
from app.services.module_detection.engine import ModuleDetectionEngine

router = APIRouter()


@router.post(
    "/detect",
    response_model=ModuleDetectResponse,
    dependencies=[Depends(verify_api_key)],
)
async def detect_modules(request: ModuleDetectRequest = Body(...)) -> dict:
    """
    Intelligently analyzes uploaded documents (text, headers, rows)
    and automatically identifies:
    - Modules
    - Forms
    - Sections
    - Categories
    - Field Groups
    - Relationships
    """
    result = await ModuleDetectionEngine.process(request)
    return result.model_dump()
