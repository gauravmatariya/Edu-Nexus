import os
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.core.security import verify_api_key
from app.core.config import settings

router = APIRouter()

class ArtifactStatusResponse(BaseModel):
    artifact_id: str
    status: str
    download_url: str

@router.get(
    "/download/{artifact_id}", 
    dependencies=[Depends(verify_api_key)]
)
async def download_artifact(artifact_id: str):
    """
    Downloads a generated artifact.
    In a real system, this would fetch from S3/GridFS.
    Here we fetch from the local output directory.
    """
    output_dir = getattr(settings, "AUTOFILL_OUTPUT_DIR", "./autofill_output")
    filepath = os.path.join(output_dir, artifact_id)
    
    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Artifact not found")
        
    return FileResponse(filepath, filename=artifact_id)

@router.get(
    "/{artifact_id}/status",
    response_model=ArtifactStatusResponse,
    dependencies=[Depends(verify_api_key)]
)
async def get_artifact_status(artifact_id: str):
    """
    Checks if an artifact is ready for download.
    """
    output_dir = getattr(settings, "AUTOFILL_OUTPUT_DIR", "./autofill_output")
    filepath = os.path.join(output_dir, artifact_id)
    
    if not os.path.exists(filepath):
        return ArtifactStatusResponse(
            artifact_id=artifact_id,
            status="PENDING_OR_NOT_FOUND",
            download_url=""
        )
        
    return ArtifactStatusResponse(
        artifact_id=artifact_id,
        status="READY",
        download_url=f"{settings.API_V1_STR}/artifact/download/{artifact_id}"
    )
