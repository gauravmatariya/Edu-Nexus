from pydantic import BaseModel
from typing import List, Optional


class AutoFillField(BaseModel):
    name: Optional[str] = ""
    label: Optional[str] = ""
    type: Optional[str] = "text"
    value: Optional[str] = None


class AnalyzeAutoFillRequest(BaseModel):
    userId: str
    instituteId: str
    moduleId: str
    fields: List[AutoFillField]


class LearnAutoFillRequest(BaseModel):
    userId: str
    instituteId: str
    moduleId: str
    entries: List[AutoFillField]
