from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional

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
    conflict: Optional[AutoFillConflict] = None
    warnings: List[str] = []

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
