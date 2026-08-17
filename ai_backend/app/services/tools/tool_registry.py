"""
app/services/tools/tool_registry.py — Python-Side Tool Registry

Step 4: Manages ToolDefinition objects and routes tool execution
through the Node Internal API.

Design:
  - ToolDefinition is a dataclass describing each tool
  - ToolRegistry maps tool names to definitions
  - execute_tool() enforces capability checks + timeout + audit logging
  - All data access goes through node_client (no direct DB)

SECURITY:
  - Tool names are whitelisted — arbitrary names are rejected
  - Input/output validated by Pydantic schemas
  - Institute scope enforced server-side by Node (tool layer cannot override)
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Dict, List, Optional, Type

from pydantic import BaseModel

logger = logging.getLogger(__name__)


# ── Tool Categories ───────────────────────────────────────────────────────

class ToolCategory(str, Enum):
    IDENTITY   = "IDENTITY"
    FACULTY    = "FACULTY"
    STUDENT    = "STUDENT"
    INSTITUTE  = "INSTITUTE"
    MODULE     = "MODULE"
    FORM       = "FORM"
    SUBMISSION = "SUBMISSION"
    ACADEMIC   = "ACADEMIC"
    KNOWLEDGE  = "KNOWLEDGE"   # Step 5: RAG knowledge tools


# ── Risk Levels ───────────────────────────────────────────────────────────

class RiskLevel(str, Enum):
    READ              = "read"
    WRITE             = "write"
    DESTRUCTIVE       = "destructive"
    SECURITY_SENSITIVE = "security_sensitive"


# ── ToolDefinition ────────────────────────────────────────────────────────

@dataclass
class ToolDefinition:
    """
    Describes a registered tool.

    Attributes:
        name:                  Unique tool identifier (e.g. "module.list")
        description:           Human-readable description (shown to LLM)
        category:              ToolCategory
        version:               Semver string
        read_only:             True for all Step 4 tools
        risk_level:            RiskLevel
        input_schema:          Pydantic model class for input validation
        output_schema:         Pydantic model class for output validation
        required_capabilities: List of AgentContext.capabilities keys required
        timeout_ms:            Max execution time in ms
        execute:               Async callable (user_context, validated_input) → dict
    """
    name:                  str
    description:           str
    category:              ToolCategory
    version:               str                         = "1.0"
    read_only:             bool                        = True
    risk_level:            RiskLevel                   = RiskLevel.READ
    input_schema:          Optional[Type[BaseModel]]   = None
    output_schema:         Optional[Type[BaseModel]]   = None
    required_capabilities: List[str]                   = field(default_factory=list)
    timeout_ms:            int                         = 8000
    execute:               Optional[Callable]          = None

    def to_info(self) -> Dict[str, Any]:
        """Safe metadata for logging/diagnostics."""
        return {
            "name":        self.name,
            "category":    self.category.value,
            "version":     self.version,
            "read_only":   self.read_only,
            "risk_level":  self.risk_level.value,
            "timeout_ms":  self.timeout_ms,
            "description": self.description[:100],
        }


# ── ToolRegistry ──────────────────────────────────────────────────────────

class ToolRegistry:
    """
    Registry of all available EduNexus tools.

    The AI selects tool names from this registry.
    It cannot call arbitrary functions or invent tool names.
    """

    def __init__(self) -> None:
        self._tools: Dict[str, ToolDefinition] = {}

    def register(self, tool: ToolDefinition) -> "ToolRegistry":
        """Register a tool. Chainable."""
        if not tool.name:
            raise ValueError("ToolDefinition.name is required")
        if not callable(tool.execute):
            raise ValueError(f"Tool '{tool.name}' must have an execute callable")
        self._tools[tool.name] = tool
        logger.debug("[ToolRegistry] Registered tool: %s", tool.name)
        return self

    def get(self, name: str) -> ToolDefinition:
        """Get a tool by name. Raises KeyError if not found."""
        if name not in self._tools:
            raise KeyError(f"Tool '{name}' is not registered in the Python ToolRegistry")
        return self._tools[name]

    def has(self, name: str) -> bool:
        return name in self._tools

    def list(self) -> List[Dict[str, Any]]:
        """Return safe tool metadata for diagnostics."""
        return [t.to_info() for t in self._tools.values()]

    def names(self) -> List[str]:
        return list(self._tools.keys())

    def by_category(self, category: ToolCategory) -> List[ToolDefinition]:
        return [t for t in self._tools.values() if t.category == category]


# ─────────────────────────────────────────────────────────────────────────────
# Global Registry + Tool Registrations
# ─────────────────────────────────────────────────────────────────────────────

from .node_client import node_client
from .tool_schemas import (
    UserGetCurrentInput, UserGetCurrentOutput,
    FacultySearchInput, FacultySearchOutput, FacultyRecord,
    ModuleListInput, ModuleListOutput, ModuleRecord,
    ModuleGetInput, ModuleGetOutput,
    SubmissionListInput, SubmissionListOutput, SubmissionRecord,
    SubmissionStatusInput, SubmissionStatusOutput,
    AcademicYearOutput,
    InstituteGetCurrentOutput,
    # Step 5: Knowledge tools
    KnowledgeSearchInput, KnowledgeGetInput,
    KnowledgeSearchOutput, KnowledgeChunkRecord,
)
from .knowledge_tools import knowledge_search_execute, knowledge_get_execute


def _build_user_context(agent_context: Dict[str, Any]) -> Dict[str, Any]:
    """
    Build the user_context payload from AgentContext.
    SECURITY: identity ALWAYS comes from the trusted agent context,
    never from LLM-supplied arguments.
    """
    user = agent_context.get("user") or {}
    return {
        "userId":        user.get("id") or user.get("userId") or user.get("user_id") or "",
        "role":          user.get("role") or "student",
        "instituteName": user.get("instituteId") or user.get("instituteName") or user.get("institute_id") or "",
        "department":    user.get("departmentId") or user.get("department") or "",
    }


# ── Tool: user.get_current ────────────────────────────────────────────────

async def _user_get_current(agent_context: Dict, args: Dict) -> Dict:
    payload  = {"user_context": _build_user_context(agent_context)}
    response = await node_client.post("/internal/ai/user/current", payload)
    return response.get("user") or {}


# ── Tool: faculty.get_current ─────────────────────────────────────────────

async def _faculty_get_current(agent_context: Dict, args: Dict) -> Dict:
    payload  = {"user_context": _build_user_context(agent_context)}
    response = await node_client.post("/internal/ai/user/current", payload)
    user = response.get("user") or {}
    return {
        "faculty_id":   user.get("user_id"),
        "name":         user.get("display_name"),
        "department":   user.get("department"),
        "institute_id": user.get("institute_id"),
        "role":         user.get("role"),
    }


# ── Tool: faculty.search ──────────────────────────────────────────────────

async def _faculty_search(agent_context: Dict, args: Dict) -> Dict:
    validated = FacultySearchInput(**{k: v for k, v in args.items() if v is not None})
    input_data: Dict[str, Any] = {}
    if validated.query:      input_data["query"]      = validated.query
    if validated.department: input_data["department"]  = validated.department
    input_data["page"]      = validated.page
    input_data["page_size"] = validated.page_size

    payload  = {"user_context": _build_user_context(agent_context), "input": input_data}
    response = await node_client.post("/internal/ai/faculty/search", payload)
    return response


# ── Tool: module.list ─────────────────────────────────────────────────────

async def _module_list(agent_context: Dict, args: Dict) -> Dict:
    validated = ModuleListInput(**{k: v for k, v in args.items() if v is not None})
    input_data: Dict[str, Any] = {"page": validated.page, "page_size": validated.page_size}
    if validated.status: input_data["status"] = validated.status

    payload  = {"user_context": _build_user_context(agent_context), "input": input_data}
    response = await node_client.post("/internal/ai/module/list", payload)
    return response


# ── Tool: module.get ──────────────────────────────────────────────────────

async def _module_get(agent_context: Dict, args: Dict) -> Dict:
    validated = ModuleGetInput(**args)
    payload  = {
        "user_context": _build_user_context(agent_context),
        "input": {"module_id": validated.module_id},
    }
    response = await node_client.post("/internal/ai/module/get", payload)
    return response


# ── Tool: submission.list ─────────────────────────────────────────────────

async def _submission_list(agent_context: Dict, args: Dict) -> Dict:
    validated = SubmissionListInput(**{k: v for k, v in args.items() if v is not None})
    input_data: Dict[str, Any] = {"page": validated.page, "page_size": validated.page_size}
    if validated.module_id:  input_data["module_id"]  = validated.module_id
    if validated.status:     input_data["status"]     = validated.status
    if validated.faculty_id: input_data["faculty_id"] = validated.faculty_id

    payload  = {"user_context": _build_user_context(agent_context), "input": input_data}
    response = await node_client.post("/internal/ai/submission/list", payload)
    return response


# ── Tool: submission.status ───────────────────────────────────────────────

async def _submission_status(agent_context: Dict, args: Dict) -> Dict:
    validated = SubmissionStatusInput(**{k: v for k, v in args.items() if v is not None})
    input_data: Dict[str, Any] = {}
    if validated.module_id:  input_data["module_id"]  = validated.module_id
    if validated.faculty_id: input_data["faculty_id"] = validated.faculty_id

    payload  = {"user_context": _build_user_context(agent_context), "input": input_data}
    response = await node_client.post("/internal/ai/submission/status", payload)
    return response


# ── Tool: academic_year.get_current ──────────────────────────────────────

async def _academic_year_get_current(agent_context: Dict, args: Dict) -> Dict:
    payload  = {"user_context": _build_user_context(agent_context)}
    response = await node_client.post("/internal/ai/academic-year/current", payload)
    return response.get("academic_year") or {}


# ── Tool: institute.get_current ───────────────────────────────────────────

async def _institute_get_current(agent_context: Dict, args: Dict) -> Dict:
    payload  = {"user_context": _build_user_context(agent_context)}
    response = await node_client.post("/internal/ai/institute/current", payload)
    return response.get("institute") or {}


# ─────────────────────────────────────────────────────────────────────────────
# Register all tools
# ─────────────────────────────────────────────────────────────────────────────

tool_registry = ToolRegistry()

tool_registry.register(ToolDefinition(
    name        = "user.get_current",
    description = "Returns safe non-sensitive identity info for the authenticated user (name, role, institute, department). No passwords or tokens.",
    category    = ToolCategory.IDENTITY,
    timeout_ms  = 5000,
    execute     = _user_get_current,
))

tool_registry.register(ToolDefinition(
    name        = "faculty.get_current",
    description = "Returns the faculty profile of the currently authenticated user. Use when role=faculty.",
    category    = ToolCategory.FACULTY,
    timeout_ms  = 5000,
    required_capabilities = ["canReadData"],
    execute     = _faculty_get_current,
))

tool_registry.register(ToolDefinition(
    name        = "faculty.search",
    description = "Search faculty within the current institute. Filters: query (name/email), department. Always institute-scoped.",
    category    = ToolCategory.FACULTY,
    input_schema = FacultySearchInput,
    output_schema = FacultySearchOutput,
    required_capabilities = ["canReadData"],
    timeout_ms  = 8000,
    execute     = _faculty_search,
))

tool_registry.register(ToolDefinition(
    name        = "module.list",
    description = "Lists modules visible to the user per role-based rules. Returns metadata only (no field definitions).",
    category    = ToolCategory.MODULE,
    input_schema = ModuleListInput,
    output_schema = ModuleListOutput,
    required_capabilities = ["canReadData"],
    timeout_ms  = 8000,
    execute     = _module_list,
))

tool_registry.register(ToolDefinition(
    name        = "module.get",
    description = "Returns a single module with full field definitions (types, labels, validation). Use for form inspection.",
    category    = ToolCategory.MODULE,
    input_schema = ModuleGetInput,
    output_schema = ModuleGetOutput,
    required_capabilities = ["canReadData"],
    timeout_ms  = 8000,
    execute     = _module_get,
))

tool_registry.register(ToolDefinition(
    name        = "submission.list",
    description = "Lists module submissions scoped to authorized user. Faculty see own; admins can filter by faculty_id.",
    category    = ToolCategory.SUBMISSION,
    input_schema = SubmissionListInput,
    output_schema = SubmissionListOutput,
    required_capabilities = ["canReadData"],
    timeout_ms  = 10000,
    execute     = _submission_list,
))

tool_registry.register(ToolDefinition(
    name        = "submission.status",
    description = "Returns completion summary: total, submitted, in_progress, pending, incomplete, completion_percentage. Prefer over submission.list for count/summary questions.",
    category    = ToolCategory.SUBMISSION,
    input_schema = SubmissionStatusInput,
    output_schema = SubmissionStatusOutput,
    required_capabilities = ["canReadData"],
    timeout_ms  = 8000,
    execute     = _submission_status,
))

tool_registry.register(ToolDefinition(
    name        = "academic_year.get_current",
    description = "Returns the current academic year and type for the user's institute from InstitutionConfig.",
    category    = ToolCategory.ACADEMIC,
    output_schema = AcademicYearOutput,
    timeout_ms  = 5000,
    execute     = _academic_year_get_current,
))

tool_registry.register(ToolDefinition(
    name        = "institute.get_current",
    description = "Returns safe institute info: name, academic year, program types, active accreditation frameworks.",
    category    = ToolCategory.INSTITUTE,
    output_schema = InstituteGetCurrentOutput,
    timeout_ms  = 5000,
    execute     = _institute_get_current,
))

# ── Step 5: Knowledge Tools ───────────────────────────────────────────────────


async def _knowledge_search(ctx: Dict[str, Any], args: Dict[str, Any]) -> Dict[str, Any]:
    return await knowledge_search_execute(agent_context=ctx, args=args)


async def _knowledge_get(ctx: Dict[str, Any], args: Dict[str, Any]) -> Dict[str, Any]:
    return await knowledge_get_execute(agent_context=ctx, args=args)


tool_registry.register(ToolDefinition(
    name         = "knowledge.search",
    description  = (
        "Search the EduNexus Knowledge Base for documentation, form definitions, "
        "field explanations, policies, templates, and approved institutional knowledge. "
        "Use for 'what does this mean', 'how does this work', 'is this field mandatory' queries. "
        "Input: query, optional module_id/form_id/department for scoped retrieval."
    ),
    category     = ToolCategory.KNOWLEDGE,
    version      = "1.0",
    read_only    = True,
    risk_level   = RiskLevel.READ,
    input_schema  = KnowledgeSearchInput,
    output_schema = KnowledgeSearchOutput,
    required_capabilities = ["canReadData"],
    timeout_ms   = 6000,
    execute      = _knowledge_search,
))

tool_registry.register(ToolDefinition(
    name         = "knowledge.get",
    description  = (
        "Retrieve a specific knowledge chunk by chunk_id. "
        "Scope is always validated — cannot retrieve chunks from other institutes. "
        "Use when a precise knowledge chunk ID is already known from a prior search."
    ),
    category     = ToolCategory.KNOWLEDGE,
    version      = "1.0",
    read_only    = True,
    risk_level   = RiskLevel.READ,
    input_schema  = KnowledgeGetInput,
    required_capabilities = ["canReadData"],
    timeout_ms   = 4000,
    execute      = _knowledge_get,
))


# ── Step 9: Memory Tools ──────────────────────────────────────────────────────
# Memory tools are user-scoped. Write operations enforce full save policy.
# Identity ALWAYS comes from agent_context (trusted), never from LLM args.

ToolCategory.MEMORY = "MEMORY"  # type: ignore[attr-defined]

try:
    from app.services.memory.memory_tools import (
        memory_search_execute,
        memory_get_execute,
        memory_save_execute,
        memory_revoke_execute,
    )

    tool_registry.register(ToolDefinition(
        name        = "memory.search",
        description = (
            "Search the current user's personal memory for saved preferences, "
            "workflow hints, and task context. Always user-scoped — cannot access other users' memories. "
            "Use to find saved output format preferences, academic year context, or workflow patterns."
        ),
        category    = ToolCategory.KNOWLEDGE,  # Closest existing category
        version     = "9.0",
        read_only   = True,
        risk_level  = RiskLevel.READ,
        required_capabilities = ["canReadData"],
        timeout_ms  = 3000,
        execute     = memory_search_execute,
    ))

    tool_registry.register(ToolDefinition(
        name        = "memory.get",
        description = (
            "Get a specific personal memory record by ID. "
            "Ownership is verified — only returns memories owned by the current user. "
            "Use when a specific memory_id is already known from a prior search."
        ),
        category    = ToolCategory.KNOWLEDGE,
        version     = "9.0",
        read_only   = True,
        risk_level  = RiskLevel.READ,
        required_capabilities = ["canReadData"],
        timeout_ms  = 2000,
        execute     = memory_get_execute,
    ))

    tool_registry.register(ToolDefinition(
        name        = "memory.save",
        description = (
            "Save a personal memory (preference, context, or workflow hint) for the current user. "
            "Full save policy is applied: forbidden content (credentials, privilege claims) is rejected. "
            "AI-initiated saves are MEDIUM confidence. "
            "Cannot create institutional or shared memories — only user-scoped personal memory."
        ),
        category    = ToolCategory.KNOWLEDGE,
        version     = "9.0",
        read_only   = False,
        risk_level  = RiskLevel.WRITE,
        required_capabilities = ["canReadData"],
        timeout_ms  = 3000,
        execute     = memory_save_execute,
    ))

    tool_registry.register(ToolDefinition(
        name        = "memory.revoke",
        description = (
            "Revoke (permanently disable) a personal memory for the current user. "
            "User can only revoke their own memories. "
            "Revoked memories are permanently excluded from all future retrieval. "
            "Use when user says 'forget my Excel preference' or 'forget this'."
        ),
        category    = ToolCategory.KNOWLEDGE,
        version     = "9.0",
        read_only   = False,
        risk_level  = RiskLevel.WRITE,
        required_capabilities = ["canReadData"],
        timeout_ms  = 3000,
        execute     = memory_revoke_execute,
    ))

    logger.info("[ToolRegistry] Step 9 memory tools registered.")

except Exception as _mem_tool_err:
    logger.warning(
        "[ToolRegistry] Step 9 memory tools unavailable (non-fatal): %s",
        _mem_tool_err
    )

logger.info(
    "[ToolRegistry] Steps 4+5+9 tools registered (%d total): %s",
    len(tool_registry.names()),
    ", ".join(tool_registry.names()),
)

