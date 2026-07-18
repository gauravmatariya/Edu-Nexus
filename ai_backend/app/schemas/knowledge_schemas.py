from pydantic import BaseModel
from typing import List, Dict, Any, Optional
from datetime import datetime

class KnowledgeEntry(BaseModel):
    field_name: str
    value: Any
    confidence: float
    source: str
    module_id: Optional[str] = None
    form_id: Optional[str] = None
    section_id: Optional[str] = None

class KnowledgeLearnRequest(BaseModel):
    user_id: str
    institute_id: str
    module_id: str
    entries: List[KnowledgeEntry]

class KnowledgeMergeRequest(BaseModel):
    record_ids: List[str]
    user_id: str
    institute_id: str

class KnowledgeRollbackRequest(BaseModel):
    record_id: str
    version_id: str
    user_id: str
    institute_id: str

class KnowledgeVersion(BaseModel):
    version_id: str
    timestamp: datetime
    user_id: str
    old_value: Optional[Any]
    new_value: Any
    reason: str

class KnowledgeResponse(BaseModel):
    success: bool
    message: str
    records_processed: int = 0
    warnings: List[str] = []
    errors: List[str] = []
    processing_time_ms: int

class KnowledgeStatsResponse(BaseModel):
    success: bool
    total_records: int
    total_versions: int
    recent_updates: int
    processing_time_ms: int

class KnowledgeHistoryResponse(BaseModel):
    success: bool
    record_id: str
    history: List[KnowledgeVersion]
    processing_time_ms: int
