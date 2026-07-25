from fastapi import APIRouter, Depends, Body, HTTPException, status
from app.core.security import verify_api_key
from app.schemas.export_schemas import ExportRequest, ExportResponse
from app.services.export.engine import IntelligentExportEngine

# In a real system, we'd fetch the file from GridFS/S3.
# For demonstration without GridFS wired in here, we'll mock the file stream fetch.
from io import BytesIO
import os

router = APIRouter()

@router.post("/document", response_model=ExportResponse, dependencies=[Depends(verify_api_key)])
async def export_document(request: ExportRequest = Body(...)) -> dict:
    """
    Intelligently exports a document by injecting auto-filled data 
    back into the original template, strictly preserving formatting.
    """
    if not request.original_document_id or not request.module_data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing required fields: original_document_id or module_data"
        )
        
    try:
        # Mock file retrieval: 
        # In production this would be `db.fs.files.find_one(...)`
        # We will create a dummy stream just to let the engine initialize.
        # This allows the API to be tested if an empty file is passed, or if we want to integrate it later.
        dummy_stream = BytesIO(b"")
        filename = request.original_document_id
        
        # If the filename ends with an extension, we'll try to use a valid empty structure if needed
        # But realistically this would be the actual downloaded bytes from the DB.
        
        result = await IntelligentExportEngine.process(request, dummy_stream, filename)
        return result.model_dump()
        
    except ValueError as ve:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(ve)
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Export engine error: {str(e)}"
        )
