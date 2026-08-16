"""
app/api/routes/v1/agent_tools.py — Agent Tool Execution API

Step 4: FastAPI router for agent tool diagnostics and execution.

Routes:
  GET  /api/v1/agent/tools/list       — List all registered tools (diagnostic)
  GET  /api/v1/agent/tools/categories — List tool categories
  POST /api/v1/agent/tools/execute    — Execute a named tool (internal use)

Security:
  - All routes require x-api-key header (existing pattern)
  - /execute additionally requires a valid agent_context in the body
  - Tool execution goes through ToolExecutor (capability-checked)
  - Results are always validated before returning
"""

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Header
from pydantic import BaseModel

from app.services.tools.tool_registry import tool_registry, ToolCategory
from app.services.tools.tool_executor import ToolExecutor
from app.services.tools.tool_schemas import ToolResult
from app.core.config import settings  # For API key validation

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/tools", tags=["Agent Tools"])

# ── API key auth dependency ───────────────────────────────────────────────

def verify_api_key(x_api_key: str = Header(None)) -> None:
    """Reuses the same x-api-key pattern as the rest of the AI backend."""
    expected = getattr(settings, "AI_ENGINE_API_KEY", None) or ""
    if not expected:
        raise HTTPException(status_code=503, detail="API key not configured.")
    if x_api_key != expected:
        raise HTTPException(status_code=401, detail="Invalid API key.")


# ── Request/Response Models ───────────────────────────────────────────────

class ToolExecuteRequest(BaseModel):
    tool_name:     str
    args:          Optional[Dict[str, Any]] = None
    agent_context: Dict[str, Any]   # Must contain user.id, user.role, etc.
    request_id:    Optional[str] = None


class ToolListItem(BaseModel):
    name:        str
    category:    str
    version:     str
    read_only:   bool
    risk_level:  str
    description: str
    timeout_ms:  int


# ── Routes ────────────────────────────────────────────────────────────────

@router.get(
    "/list",
    response_model=Dict[str, Any],
    summary="List all registered tools",
    description="Returns metadata for all tools in the Python ToolRegistry. Diagnostic endpoint.",
)
async def list_tools(_: None = Depends(verify_api_key)):
    """List all registered tools (names, categories, versions)."""
    tools = tool_registry.list()
    return {
        "success": True,
        "count":   len(tools),
        "tools":   tools,
    }


@router.get(
    "/categories",
    response_model=Dict[str, Any],
    summary="List tool categories",
)
async def list_categories(_: None = Depends(verify_api_key)):
    """List available tool categories."""
    categories = [c.value for c in ToolCategory]
    by_category: Dict[str, List[str]] = {}
    for cat in categories:
        names = [t["name"] for t in tool_registry.list() if t.get("category") == cat]
        if names:
            by_category[cat] = names
    return {"success": True, "categories": by_category}


@router.post(
    "/execute",
    response_model=Dict[str, Any],
    summary="Execute a registered tool",
    description="Execute a named tool with validated agent context. Used internally by the agent pipeline.",
)
async def execute_tool(
    request: ToolExecuteRequest,
    _: None = Depends(verify_api_key),
):
    """Execute a registered tool with capability checking."""
    if not request.tool_name:
        raise HTTPException(status_code=400, detail="tool_name is required")

    if not tool_registry.has(request.tool_name):
        raise HTTPException(
            status_code=404,
            detail=f"Tool '{request.tool_name}' is not registered. "
                   f"Available tools: {', '.join(tool_registry.names())}",
        )

    executor = ToolExecutor()
    result: ToolResult = await executor.execute(
        tool_name     = request.tool_name,
        args          = request.args or {},
        agent_context = request.agent_context,
        request_id    = request.request_id,
    )

    return {
        "success":     result.success,
        "tool_name":   result.tool_name,
        "data":        result.data,
        "error":       result.error,
        "error_code":  result.error_code,
        "duration_ms": result.duration_ms,
    }
