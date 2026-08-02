from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone


# ── Context Models ────────────────────────────────────────────────────────
class ModuleContext(BaseModel):
    module_id: str
    form_id: Optional[str] = None
    section_id: Optional[str] = None
    status: Optional[str] = None
    completion_percentage: float = 0.0
    validation_issues: List[Dict[str, Any]] = []
    recent_changes: Optional[Dict[str, Any]] = None


class AccreditationContext(BaseModel):
    active_cycle: Optional[str] = None
    target_framework: Optional[str] = None  # e.g., "NAAC", "NBA"
    readiness_score: float = 0.0
    nirf_score: float = 0.0
    criteria_scores: Optional[Dict[str, float]] = None
    missing_criteria: List[str] = []
    total_evidence_records: int = 0


class InstitutionalContext(BaseModel):
    user_id: str
    institute_id: str
    role: str
    department: Optional[str] = None
    current_view: Optional[str] = None        # Phase 6: current page/module being viewed
    document_category: Optional[str] = None  # Phase 6: category of open document
    workspace_state: Optional[ModuleContext] = None
    accreditation_state: Optional[AccreditationContext] = None
    recent_history: List[Dict[str, Any]] = []
    department_stats: Dict[str, Any] = {}    # Phase 6: recent dept submission counts


# ── Chat Models ───────────────────────────────────────────────────────────
class ChatMessage(BaseModel):
    role: str  # "user", "assistant", "system"
    content: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    sources: List[Dict[str, Any]] = []  # Citations from Knowledge Brain


class ChatSession(BaseModel):
    session_id: str
    user_id: str
    institute_id: str
    messages: List[ChatMessage] = []
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    context: Optional[InstitutionalContext] = None


class ChatRequest(BaseModel):
    session_id: Optional[str] = None
    message: str
    context: Optional[InstitutionalContext] = None


class ChatResponse(BaseModel):
    session_id: str
    message: ChatMessage
    processing_time_ms: int


# ── Prediction & Anomaly Models ───────────────────────────────────────────
class Prediction(BaseModel):
    prediction_id: str
    target: str  # e.g., "deadline_risk", "submission_trend"
    confidence: float
    forecast: Any
    reasoning: str
    evidence: List[Dict[str, Any]] = []
    recommended_action: Optional[str] = None    # Phase 6
    mitigation_urgency: Optional[str] = None    # Phase 6: "critical", "high", "medium", "low"


class Anomaly(BaseModel):
    anomaly_id: str
    institute_id: str = ""                    # Phase 6: scoped to institution
    category: str  # "outlier", "duplicate", "inconsistency", "data_mutation"
    severity: str  # "Critical", "High", "Medium", "Low"
    description: str
    explanation: str = ""
    affected_records: List[Dict[str, Any]] = []
    investigation_steps: List[str] = []
    status: str = "open"  # "open", "resolved", "ignored"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AnomalyResponse(BaseModel):
    success: bool
    anomalies: List[Anomaly] = []
    stats: Dict[str, int] = {}
    processing_time_ms: int


# ── Governance Models ─────────────────────────────────────────────────────
class AuditEntry(BaseModel):
    audit_id: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    user_id: str
    institute_id: str
    action_type: str  # "recommendation_accepted", "chat_query", "anomaly_resolved", etc.
    details: Dict[str, Any] = {}
    confidence: Optional[float] = None
