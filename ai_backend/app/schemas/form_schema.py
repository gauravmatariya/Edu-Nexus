from enum import Enum
from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional

class FormFieldType(str, Enum):
    TEXT = "TEXT"
    NUMBER = "NUMBER"
    DECIMAL = "DECIMAL"
    DATE = "DATE"
    BOOLEAN = "BOOLEAN"
    SELECT = "SELECT"
    MULTI_SELECT = "MULTI_SELECT"
    EMAIL = "EMAIL"
    PHONE = "PHONE"
    URL = "URL"
    TEXTAREA = "TEXTAREA"
    FILE = "FILE"
    TABLE = "TABLE"
    REPEATING_GROUP = "REPEATING_GROUP"


class FormFieldSchema(BaseModel):
    field_id: str
    label: str
    key: str
    type: FormFieldType = FormFieldType.TEXT
    required: bool = False
    default: Optional[Any] = None
    options: Optional[List[str]] = None
    validation: Optional[Dict[str, Any]] = None
    source_hint: Optional[str] = None
    position: Optional[Dict[str, Any]] = None  # e.g., {"target_sheet": "Sheet1", "target_cell": "B2"}
    section: Optional[str] = None
    is_calculated: bool = False
    formula: Optional[str] = None


class FormSchema(BaseModel):
    form_id: str
    module_id: str
    name: str
    version: str = "1.0"
    academic_year: Optional[str] = None
    fields: List[FormFieldSchema] = []
