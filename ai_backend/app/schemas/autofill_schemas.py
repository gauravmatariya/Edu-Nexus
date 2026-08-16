from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional
from enum import Enum

# ── Step 7: Autofill Enums & Models ───────────────────────────────────────────

class FieldStatus(str, Enum):
    AVAILABLE = "AVAILABLE"
    MISSING = "MISSING"
    AMBIGUOUS = "AMBIGUOUS"
    INVALID = "INVALID"
    NOT_APPLICABLE = "NOT_APPLICABLE"


class AutofillDecision(str, Enum):
    FILL = "FILL"
    LEAVE_BLANK = "LEAVE_BLANK"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    USE_DEFAULT = "USE_DEFAULT"
    NOT_APPLICABLE = "NOT_APPLICABLE"
    INVALID = "INVALID"


class FieldProvenance(BaseModel):
    source: str
    source_reference: Optional[str] = None
    method: str
    confidence: float
    transformation: Optional[str] = None
    validation_status: Optional[str] = None


class AutoFillConflict(BaseModel):
    old_value: Any
    new_value: Any
    source: str
    confidence: float
    recommendation: str
    reason: str


class AutoFillField(BaseModel):
    name: str
    suggested_value: Optional[Any] = None
    confidence: float = 0.0
    data_source: Optional[str] = None
    resolution_path: Optional[str] = None  # Phase 6: traceable resolution
    conflict: Optional[AutoFillConflict] = None
    warnings: List[str] = []
    validation_errors: List[str] = []  # Phase 6: post-fill validation
    
    # Step 7 Extensions
    status: FieldStatus = FieldStatus.AVAILABLE
    decision: AutofillDecision = AutofillDecision.LEAVE_BLANK
    provenance: Optional[FieldProvenance] = None
    target_location: Optional[Dict[str, Any]] = None  # e.g., cell reference


class AutoFillSection(BaseModel):
    name: str
    fields: List[AutoFillField] = []
    confidence: float = 0.0


class AutoFillForm(BaseModel):
    name: str
    sections: List[AutoFillSection] = []
    confidence: float = 0.0


class AutoFillModule(BaseModel):
    name: str
    forms: List[AutoFillForm] = []
    confidence: float = 0.0
    warnings: List[str] = []


class AutoFillRequest(BaseModel):
    module_id: str
    user_id: str
    institute_id: str
    department: Optional[str] = None
    fields: List[Dict[str, Any]]
    existing_data: Optional[Dict[str, Any]] = {}


class AutoFillResponse(BaseModel):
    success: bool
    module: AutoFillModule
    stats: Dict[str, Any] = {}
    warnings: List[str] = []
    processing_time_ms: int


class AutoFillApproveRequest(BaseModel):
    """Phase 6: Submit approved/rejected fields for Knowledge Brain learning."""

    module_id: str
    user_id: str
    institute_id: str
    approved_fields: List[Dict[str, Any]] = []  # fields accepted by admin
    rejected_fields: List[Dict[str, Any]] = []  # fields rejected by admin


class AutoFillApproveResponse(BaseModel):
    success: bool
    learned_count: int = 0
    rejected_count: int = 0
    message: str
    processing_time_ms: int
