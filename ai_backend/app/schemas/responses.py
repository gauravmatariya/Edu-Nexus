from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional

# ---------------------------------------------------------
# Status Responses
# ---------------------------------------------------------


class StatusComponents(BaseModel):
    mongodb: Optional[str] = None
    openrouter: Optional[str] = None
    ocr: Optional[str] = None


class SystemStats(BaseModel):
    cpu_percent: Optional[float] = None
    ram_percent: Optional[float] = None
    uptime: Optional[float] = None


class StatusResponse(BaseModel):
    status: str
    service: str
    configured: bool = False
    model: Optional[str] = None
    fallbackModels: Optional[List[str]] = None
    baseUrl: Optional[str] = None
    maxFileSize: Optional[int] = None
    components: StatusComponents
    system: SystemStats


class TestConnectionResponse(BaseModel):
    success: bool
    message: str


# ---------------------------------------------------------
# Document Analysis Responses
# ---------------------------------------------------------


class AutoFillFieldSchema(BaseModel):
    name: str = Field(description="Camel case field name")
    label: str = Field(description="Original label from document")
    type: str = Field(description="Field input type")
    required: bool = False
    options: Optional[List[str]] = None
    value: Optional[str] = None


class ExtractedModule(BaseModel):
    name: str
    icon: str
    fields: List[AutoFillFieldSchema]


class DocumentMetadata(BaseModel):
    format: Optional[str] = None
    fileName: Optional[str] = None
    pages: Optional[int] = None
    paragraphs: Optional[int] = None
    sheets: Optional[int] = None
    totalRows: Optional[int] = None
    needsMultimodal: Optional[bool] = None
    attachmentKind: Optional[str] = None
    truncated: Optional[bool] = None
    error: Optional[bool] = None
    mimeType: Optional[str] = None
    fileSize: Optional[int] = None
    documentType: Optional[str] = None
    extractionStatus: Optional[str] = None


class ExtractedStructure(BaseModel):
    headings: Optional[List[Dict[str, Any]]] = None
    sections: Optional[List[Dict[str, Any]]] = None
    tables: Optional[List[Dict[str, Any]]] = None
    repeatingGroups: Optional[List[Dict[str, Any]]] = None
    requiredFields: Optional[List[str]] = None


class AnalyzeDocumentResponse(BaseModel):
    success: bool
    bundleName: str
    modules: List[ExtractedModule]
    metadata: DocumentMetadata
    extractedStructure: Optional[ExtractedStructure] = None


# ---------------------------------------------------------
# Auto Fill Responses
# ---------------------------------------------------------


class AutoFillStats(BaseModel):
    total: int
    filled: int
    missing: int
    matched_keys: List[str]


class AnalyzeAutoFillResponse(BaseModel):
    success: bool
    fields: List[AutoFillFieldSchema]
    stats: AutoFillStats


class LearnAutoFillResponse(BaseModel):
    success: bool
    message: str
