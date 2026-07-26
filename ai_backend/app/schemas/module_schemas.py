from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional


class FieldSchema(BaseModel):
    name: str
    label: str
    type: str = "text"
    required: bool = False
    options: Optional[List[str]] = None
    confidence: float = 1.0


class FieldGroupSchema(BaseModel):
    name: str
    fields: List[FieldSchema]
    confidence: float = 1.0


class SectionSchema(BaseModel):
    name: str
    groups: List[FieldGroupSchema]
    confidence: float = 1.0


class FormSchema(BaseModel):
    name: str
    sections: List[SectionSchema]
    confidence: float = 1.0


class RelationshipSchema(BaseModel):
    source: str
    target: str
    type: str


class ModuleSchema(BaseModel):
    name: str
    icon: str = "📁"
    forms: List[FormSchema]
    relationships: Optional[List[RelationshipSchema]] = []
    confidence: float = 1.0


class ModuleDetectRequest(BaseModel):
    document_text: Optional[str] = ""
    structured_nodes: Optional[Dict[str, Any]] = None
    headers: Optional[List[str]] = []
    rows: Optional[List[List[Any]]] = []
    metadata: Optional[Dict[str, Any]] = {}


class ModuleDetectResponse(BaseModel):
    success: bool
    modules: List[ModuleSchema]
    warnings: List[str] = []
    processing_time_ms: int
