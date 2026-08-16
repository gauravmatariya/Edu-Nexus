"""
app/api/routes/v1/multi_agent.py — Multi-Agent System API

POST /api/v1/agent/run — Submit a complex user goal to the multi-agent system.

Security:
  - Requires valid API key authentication (same as all v1 routes)
  - agent_context is built server-side from authenticated user — never from request body
  - No prompt injection into internal agent routing
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

logger = logging.getLogger("ai_backend.api.multi_agent")

router = APIRouter(prefix="/agent", tags=["Multi-Agent"])


# ── Request / Response Models ─────────────────────────────────────────────────

class AgentRunRequest(BaseModel):
    goal: str = Field(..., min_length=5, max_length=2000, description="Complex user goal in natural language")
    complexity_override: Optional[str] = Field(
        None,
        description="Override complexity classification: 'simple' | 'moderate' | 'complex'",
    )
    context_hints: Optional[Dict[str, Any]] = Field(
        None,
        description="Optional additional context (e.g., module_id, document_path). Never contains credentials."
    )


class AgentRunResponse(BaseModel):
    task_id: str
    success: bool
    response: str
    warnings: list
    budget_usage: Dict[str, Any]
    agent_trace: list
    context: Optional[Dict] = None


# ── Route ─────────────────────────────────────────────────────────────────────

@router.post(
    "/run",
    response_model=AgentRunResponse,
    summary="Submit a complex goal to the multi-agent system",
    description=(
        "The multi-agent system receives a natural-language goal, classifies complexity, "
        "builds a task graph of specialized agents, and returns a synthesized response. "
        "Supports complex multi-step tasks like form analysis, data retrieval, and analytics."
    ),
)
async def run_agent(
    request: Request,
    payload: AgentRunRequest,
):
    """
    Execute a user goal through the multi-agent pipeline.
    
    The agent_context is built from the authenticated request — never from the payload.
    All tool calls are read-only and scoped to the authenticated user's institute.
    """
    # 1. Extract agent context from request state (set by middleware)
    agent_context = getattr(request.state, "agent_context", None)
    if agent_context is None:
        # Build minimal context from request headers if middleware didn't populate
        agent_context = {
            "user_id": getattr(request.state, "user_id", "unknown"),
            "institute_id": getattr(request.state, "institute_id", "unknown"),
            "capabilities": getattr(request.state, "capabilities", []),
            "workspace_path": getattr(request.state, "workspace_path", None),
        }
    
    # 2. Merge optional context hints (only safe, non-credential fields)
    if payload.context_hints:
        safe_hint_keys = {"module_id", "document_path", "form_id", "academic_year"}
        for key in safe_hint_keys:
            if key in payload.context_hints:
                agent_context[key] = payload.context_hints[key]
    
    # 3. Import and run supervisor
    try:
        from app.services.agents.supervisor_agent import supervisor_agent
        
        result = await supervisor_agent.run(
            user_goal=payload.goal,
            agent_context=agent_context,
            complexity_override=payload.complexity_override,
        )
        
        return AgentRunResponse(
            task_id=result.get("task_id", "unknown"),
            success=result.get("success", True),
            response=result.get("response", "Task completed."),
            warnings=result.get("warnings", []),
            budget_usage=result.get("budget_usage", {}),
            agent_trace=result.get("agent_trace", []),
            context=result.get("context"),
        )
    
    except Exception as e:
        logger.error(f"[multi_agent] Unexpected error: {type(e).__name__}: {str(e)[:120]}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The multi-agent system encountered an unexpected error. Please try again.",
        )


@router.get(
    "/status",
    summary="Get multi-agent system status",
    description="Returns provider health, routing configuration, and registered agents.",
)
async def get_agent_status():
    """Return operational status of the multi-agent system."""
    try:
        from app.services.ai.model_router import model_router
        from app.services.ai.provider_health import provider_health
        from app.services.agents.agent_registry import agent_registry
        from app.services.ai.provider_observability import provider_observability
        
        return {
            "status": "operational",
            "routing": model_router.get_routing_summary(),
            "provider_health": provider_health.get_all_states(),
            "registered_agents": agent_registry.list_agents(),
            "supported_task_types": agent_registry.list_task_types(),
            "observability": provider_observability.get_provider_stats(),
        }
    except Exception as e:
        logger.error(f"[multi_agent status] Error: {e}")
        return {"status": "error", "detail": str(e)[:80]}
