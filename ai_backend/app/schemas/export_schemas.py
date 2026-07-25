from pydantic import BaseModel
from typing import List, Dict, Any, Optional
from datetime import datetime
from app.schemas.autofill_schemas import AutoFillModule


class ExportRequest(BaseModel):
    user_id: str
    institute_id: str
    original_document_id: (
        str  # ID to locate the master document (file path / GridFS id)
    )
    module_data: AutoFillModule  # The populated data to inject
    export_format: Optional[str] = (
        None  # e.g. "xlsx", "docx", "pdf" (defaults to original)
    )


class ExportValidationResult(BaseModel):
    is_valid: bool
    fields_injected: int
    fields_missing: int
    missing_fields_list: List[str]
    formatting_warnings: List[str]


class ExportResponse(BaseModel):
    success: bool
    export_id: str  # ID to download the generated document
    download_url: str
    validation: ExportValidationResult
    processing_time_ms: int
    message: str
