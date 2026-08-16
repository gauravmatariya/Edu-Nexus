"""
app/services/tools/tool_schemas.py — Tool Input/Output Pydantic Models

Step 4: Defines validated schemas for every tool.

SECURITY:
  - Output models explicitly exclude sensitive fields
  - passwordHash, sessions, mfaSecret etc. NEVER appear in output models
  - All string fields have max_length constraints
  - All integer fields have min/max constraints
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator


# ─────────────────────────────────────────────────────────────────────────────
# Shared context model
# ─────────────────────────────────────────────────────────────────────────────

class UserContext(BaseModel):
    """Trusted user context forwarded from the authenticated agent pipeline."""
    user_id:       str = Field(..., min_length=1, max_length=200)
    role:          str = Field(..., min_length=1, max_length=50)
    institute_name: str = Field(default="", max_length=200)
    department:    str  = Field(default="", max_length=200)

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: str) -> str:
        allowed = {"student", "faculty", "admin", "institute_admin", "university_admin", "super_admin"}
        if v not in allowed:
            raise ValueError(f"Invalid role: {v}")
        return v


# ─────────────────────────────────────────────────────────────────────────────
# user.get_current
# ─────────────────────────────────────────────────────────────────────────────

class UserGetCurrentInput(BaseModel):
    """No input required — identity comes from user_context."""
    pass


class UserGetCurrentOutput(BaseModel):
    """Safe identity fields only. No passwords, tokens, sessions."""
    user_id:       Optional[str] = None
    display_name:  Optional[str] = None
    role:          Optional[str] = None
    institute_id:  Optional[str] = None
    department:    Optional[str] = None
    email:         Optional[str] = None

    # NEVER add: password, passwordHash, sessions, mfaSecret, google, tokens


# ─────────────────────────────────────────────────────────────────────────────
# faculty.search
# ─────────────────────────────────────────────────────────────────────────────

class FacultySearchInput(BaseModel):
    query:      Optional[str] = Field(default=None, max_length=100)
    department: Optional[str] = Field(default=None, max_length=100)
    page:       int           = Field(default=1, ge=1)
    page_size:  int           = Field(default=20, ge=1, le=50)


class FacultyRecord(BaseModel):
    user_id:      Optional[str] = None
    display_name: Optional[str] = None
    department:   Optional[str] = None
    email:        Optional[str] = None
    institute_id: Optional[str] = None


class FacultySearchOutput(BaseModel):
    results:   List[FacultyRecord] = []
    total:     int  = 0
    page:      int  = 1
    page_size: int  = 20
    has_more:  bool = False


# ─────────────────────────────────────────────────────────────────────────────
# module.list
# ─────────────────────────────────────────────────────────────────────────────

class ModuleListInput(BaseModel):
    status:    Optional[str] = Field(default=None, max_length=30)
    page:      int           = Field(default=1, ge=1)
    page_size: int           = Field(default=20, ge=1, le=50)


class ModuleRecord(BaseModel):
    module_id:        Optional[str]  = None
    name:             Optional[str]  = None
    icon:             Optional[str]  = None
    description:      Optional[str]  = None
    category:         Optional[str]  = None
    sheet_section:    Optional[str]  = None
    lifecycle_status: Optional[str]  = None
    institute_name:   Optional[str]  = None
    role_access:      Optional[str]  = None
    is_default:       Optional[bool] = None
    created_at:       Optional[str]  = None


class ModuleListOutput(BaseModel):
    results:   List[ModuleRecord] = []
    total:     int  = 0
    page:      int  = 1
    page_size: int  = 20
    has_more:  bool = False


# ─────────────────────────────────────────────────────────────────────────────
# module.get
# ─────────────────────────────────────────────────────────────────────────────

class ModuleGetInput(BaseModel):
    module_id: str = Field(..., min_length=1, max_length=100)


class FieldDefinition(BaseModel):
    name:              Optional[str]  = None
    label:             Optional[str]  = None
    type:              Optional[str]  = None
    required:          Optional[bool] = None
    options:           Optional[List[Any]] = None
    standard_key:      Optional[str]  = None
    semantic_role:     Optional[str]  = None
    validation_config: Optional[Dict[str, Any]] = None


class ModuleGetOutput(BaseModel):
    module: Optional[Dict[str, Any]] = None   # Full module with fields
    # Note: fields array is included in module dict


# ─────────────────────────────────────────────────────────────────────────────
# submission.list
# ─────────────────────────────────────────────────────────────────────────────

class SubmissionListInput(BaseModel):
    module_id:  Optional[str] = Field(default=None, max_length=100)
    status:     Optional[str] = Field(default=None, max_length=30)
    faculty_id: Optional[str] = Field(default=None, max_length=100)
    page:       int           = Field(default=1, ge=1)
    page_size:  int           = Field(default=20, ge=1, le=50)


class SubmissionRecord(BaseModel):
    id:            Optional[str] = None
    module_id:     Optional[str] = None
    module_name:   Optional[str] = None
    batch_id:      Optional[str] = None
    batch_name:    Optional[str] = None
    user_id:       Optional[str] = None
    user_name:     Optional[str] = None
    status:        Optional[str] = None
    submitted_at:  Optional[str] = None
    created_at:    Optional[str] = None
    institute_name: Optional[str] = None

    # NEVER add: formData (raw submission content — can be large and sensitive)


class SubmissionListOutput(BaseModel):
    results:   List[SubmissionRecord] = []
    total:     int  = 0
    page:      int  = 1
    page_size: int  = 20
    has_more:  bool = False


# ─────────────────────────────────────────────────────────────────────────────
# submission.status
# ─────────────────────────────────────────────────────────────────────────────

class SubmissionStatusInput(BaseModel):
    module_id:  Optional[str] = Field(default=None, max_length=100)
    faculty_id: Optional[str] = Field(default=None, max_length=100)


class SubmissionStatusData(BaseModel):
    total:                 int   = 0
    submitted:             int   = 0
    in_progress:           int   = 0
    pending:               int   = 0
    incomplete:            int   = 0
    completion_percentage: float = 0.0


class SubmissionStatusOutput(BaseModel):
    status: SubmissionStatusData = SubmissionStatusData()


# ─────────────────────────────────────────────────────────────────────────────
# academic_year.get_current
# ─────────────────────────────────────────────────────────────────────────────

class AcademicYearData(BaseModel):
    current_year:  Optional[str] = None
    year_type:     Optional[str] = None
    institute_id:  Optional[str] = None


class AcademicYearOutput(BaseModel):
    current_year:  Optional[str] = None
    year_type:     Optional[str] = None
    institute_id:  Optional[str] = None


# ─────────────────────────────────────────────────────────────────────────────
# institute.get_current
# ─────────────────────────────────────────────────────────────────────────────

class AccreditationRecord(BaseModel):
    id:    Optional[str] = None
    name:  Optional[str] = None
    grade: Optional[str] = None


class InstituteGetCurrentOutput(BaseModel):
    institute_id:              Optional[str]             = None
    display_name:              Optional[str]             = None
    short_name:                Optional[str]             = None
    country:                   Optional[str]             = None
    timezone:                  Optional[str]             = None
    program_types:             Optional[List[str]]       = None
    academic_year:             Optional[str]             = None
    year_type:                 Optional[str]             = None
    accreditation_frameworks:  List[AccreditationRecord] = []

    # NEVER add: internal config keys, admin emails, API settings


# ─────────────────────────────────────────────────────────────────────────────
# ToolResult — standard wrapper for all tool outputs
# ─────────────────────────────────────────────────────────────────────────────

class ToolResult(BaseModel):
    """Standard wrapper returned by ToolExecutor."""
    success:   bool
    tool_name: str
    data:      Optional[Any]     = None
    error:     Optional[str]     = None
    error_code: Optional[str]    = None
    duration_ms: Optional[float] = None


# ─────────────────────────────────────────────────────────────────────────────
# Step 5: Knowledge Tools
# ─────────────────────────────────────────────────────────────────────────────

class KnowledgeSearchInput(BaseModel):
    """
    Input for knowledge.search tool.

    SECURITY: institute_id is NOT accepted here — it is always sourced
    from agent_context by the tool executor.
    """
    query:        str            = Field(..., min_length=1, max_length=500)
    module_id:    Optional[str]  = Field(default=None, max_length=200)
    form_id:      Optional[str]  = Field(default=None, max_length=200)
    department:   Optional[str]  = Field(default=None, max_length=200)
    source_types: Optional[List[str]] = None   # filter by KnowledgeSourceType values
    top_k:        int            = Field(default=5, ge=1, le=10)   # max 10, never expose all chunks


class KnowledgeGetInput(BaseModel):
    """
    Input for knowledge.get tool — retrieve a specific chunk by ID.

    Scope validation is always performed server-side.
    """
    chunk_id:     Optional[str] = Field(default=None, max_length=200)
    knowledge_id: Optional[str] = Field(default=None, max_length=200)

    @field_validator("chunk_id", "knowledge_id", mode="before")
    @classmethod
    def strip_input(cls, v: Optional[str]) -> Optional[str]:
        return v.strip() if v else None


class KnowledgeChunkRecord(BaseModel):
    """
    Safe chunk record returned by knowledge tools.
    Contains NO raw database IDs or internal implementation details.
    All citations must originate from this model — never fabricated.
    """
    chunk_id:         str
    title:            str
    text_preview:     str           # first 200 chars
    section:          Optional[str] = None
    page:             Optional[int] = None
    source_type:      str
    source_authority: str
    source_filename:  Optional[str] = None
    version:          int           = 1
    semantic_score:   float         = 0.0
    rerank_score:     float         = 0.0

    # Never include: knowledge_id internals, institute_id, user_id (private scope data)


class KnowledgeSearchOutput(BaseModel):
    """Output returned by knowledge.search tool."""
    chunks:         List[KnowledgeChunkRecord] = []
    total_found:    int                        = 0
    search_method:  str                        = "hybrid"   # "semantic" | "lexical" | "hybrid" | "fallback"
    has_results:    bool                       = False
    query_used:     str                        = ""
    insufficient_evidence: bool                = False

