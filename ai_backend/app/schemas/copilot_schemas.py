from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional


class CopilotContext(BaseModel):
    user_id: str
    institute_id: str
    department: Optional[str] = None
    module_id: Optional[str] = None
    form_id: Optional[str] = None
    section_id: Optional[str] = None
    recent_changes: Optional[Dict[str, Any]] = None


class CopilotRecommendation(BaseModel):
    recommendation_id: str
    category: str  # e.g., Missing Information, Duplicate Records, Formatting
    priority: str  # Critical, High, Medium, Low, Informational
    confidence: float
    affected_module: Optional[str] = None
    affected_form: Optional[str] = None
    affected_section: Optional[str] = None
    affected_fields: List[str] = []
    description: str
    reason: str
    suggested_action: Dict[str, Any]


class CopilotResponse(BaseModel):
    success: bool
    recommendations: List[CopilotRecommendation]
    stats: Dict[str, Any]
    warnings: List[str] = []
    errors: List[str] = []
    processing_time_ms: int


class CopilotStatusResponse(BaseModel):
    success: bool
    status: str
    last_analyzed: Optional[str]
    processing_time_ms: int
