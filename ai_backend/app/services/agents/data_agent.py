"""
app/services/agents/data_agent.py — DataAgent

Step 4: Orchestrates read-only data retrieval for AI responses.
Step 6: Upgraded to extend BaseAgent for multi-agent compatibility.

Design:
  - Receives a data task (intent + user prompt + agent context)
  - Selects relevant tool(s) from the ToolRegistry based on intent
  - Executes them through ToolExecutor (capability-checked, timed)
  - Returns DataAgentResult (legacy) or AgentOutput (Step 6)
  - Optionally runs DataAnalyzer for summary/count questions
  - NEVER writes data
  - NEVER accesses the database directly
  - NEVER exposes secrets or raw error messages to the LLM

SECURITY:
  - All data access goes through ToolExecutor → NodeInternalClient → Node
  - Institute scope is enforced by Node (DataAgent cannot override)
  - Tool selection is deterministic (not LLM-driven)
  - Failed tools result in partial results, not exceptions
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set

from ..tools.tool_executor import ToolExecutor, ToolErrorCode
from ..tools.tool_schemas import ToolResult
from ..analytics.data_analyzer import DataAnalyzer
from ..agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType

try:
    from ..agents.base_agent import BaseAgent
    from ..ai.provider_registry import ModelCapability
    _BASE_AVAILABLE = True
except ImportError:
    BaseAgent = object
    _BASE_AVAILABLE = False

logger = logging.getLogger(__name__)


# ── Intent → Tool Mapping ─────────────────────────────────────────────────
# Deterministic mapping from intent signals to tool names.
# The DataAgent does NOT let the LLM choose tools freely.

INTENT_TOOL_MAP: Dict[str, List[str]] = {
    # Submission queries
    "submission_count":  ["submission.status"],
    "submission_list":   ["submission.list"],
    "submission_status": ["submission.status"],
    "incomplete":        ["submission.status"],

    # Module queries
    "module_list":   ["module.list"],
    "module_detail": ["module.get"],
    "form_inspect":  ["module.get"],

    # Faculty queries
    "faculty_profile": ["faculty.get_current"],
    "faculty_search":  ["faculty.search"],
    "faculty_list":    ["faculty.search"],

    # Context queries
    "user_context":      ["user.get_current"],
    "academic_year":     ["academic_year.get_current"],
    "institute_context": ["institute.get_current"],

    # Default for DATA_QUERY with no specific intent
    "data_query": ["submission.status", "module.list"],
}


def _select_tools(intent: str, user_prompt: str, context: Dict[str, Any]) -> List[str]:
    """
    Deterministically select tools based on intent and prompt keywords.
    Returns a list of tool names to execute (in order).
    """
    prompt_lower = (user_prompt or "").lower()

    # Submission-related
    if any(kw in prompt_lower for kw in ["submission", "submit", "record", "form", "jama", "incomplete", "pending"]):
        if any(kw in prompt_lower for kw in ["kitne", "how many", "count", "total", "summary", "status", "percentage"]):
            return ["submission.status"]
        return ["submission.list"]

    # Module-related
    if any(kw in prompt_lower for kw in ["module", "form field", "field", "section"]):
        if any(kw in prompt_lower for kw in ["field", "type", "column", "attribute"]):
            # Need specific module_id from context
            module_id = (context.get("location") or {}).get("moduleId") or (context.get("location") or {}).get("module_id")
            if module_id:
                return ["module.get"]
        return ["module.list"]

    # Faculty-related
    if any(kw in prompt_lower for kw in ["faculty", "teacher", "staff", "professor"]):
        if any(kw in prompt_lower for kw in ["my", "mera", "mere", "i am"]):
            return ["faculty.get_current"]
        return ["faculty.search"]

    # Academic year
    if any(kw in prompt_lower for kw in ["academic year", "semester", "session", "year"]):
        return ["academic_year.get_current"]

    # Institute
    if any(kw in prompt_lower for kw in ["institute", "college", "university", "institution"]):
        return ["institute.get_current"]

    # User identity
    if any(kw in prompt_lower for kw in ["who am i", "my profile", "about me", "mera profile"]):
        return ["user.get_current"]

    # Intent-based fallback
    return INTENT_TOOL_MAP.get(intent, ["submission.status"])


# ── DataAgentResult ───────────────────────────────────────────────────────

@dataclass
class DataAgentResult:
    """
    Result returned by DataAgent to the LLM.

    Contains:
      - tool_results: raw data from tool executions
      - summary: optional analytics summary
      - errors: list of tool error messages (safe, no internal details)
      - grounding_context: formatted string for LLM prompt injection
    """
    tool_results:      List[ToolResult]         = field(default_factory=list)
    summary:           Optional[Dict[str, Any]] = None
    errors:            List[str]                = field(default_factory=list)
    tools_executed:    List[str]                = field(default_factory=list)
    grounding_context: str                      = ""

    @property
    def has_data(self) -> bool:
        return any(r.success and r.data for r in self.tool_results)

    @property
    def is_complete_failure(self) -> bool:
        return not self.has_data and bool(self.errors)


# ── DataAgent ─────────────────────────────────────────────────────────────

class DataAgent(BaseAgent if _BASE_AVAILABLE else object):
    """
    Orchestrates read-only data retrieval for AI response grounding.

    Step 6: Now extends BaseAgent for multi-agent compatibility.
    Backward compatible: run() still works as before.

    Usage (legacy):
        agent = DataAgent()
        result = await agent.run(
            intent="DATA_QUERY",
            user_prompt="kitne incomplete submissions hain",
            agent_context=context_dict,
            request_id="req-xyz",
        )

    Usage (Step 6 multi-agent):
        output = await agent.execute(message, ctx)  # Returns AgentOutput
    """

    # BaseAgent class attributes
    name = "DataAgent"
    version = "2.0"
    task_types = ["data", "data_query", "retrieval"]
    required_model_capabilities: Set = set()
    preferred_complexity = "moderate"
    prefers_tools = True

    def __init__(self, executor: ToolExecutor = None):
        if _BASE_AVAILABLE:
            super().__init__()
        self._executor = executor or ToolExecutor()

    async def run(
        self,
        intent: str,
        user_prompt: str,
        agent_context: Dict[str, Any],
        *,
        tool_args: Optional[Dict[str, Any]] = None,
        request_id: Optional[str] = None,
    ) -> DataAgentResult:
        """
        Select and execute tools for the given user request.

        Args:
            intent:        Intent type (from IntentClassifier)
            user_prompt:   Original user message
            agent_context: AgentContext dict (user, capabilities, location)
            tool_args:     Optional explicit tool arguments from planner
            request_id:    For audit logging

        Returns:
            DataAgentResult with data and formatted grounding context
        """
        # ── Select tools ──────────────────────────────────────────────────
        tool_names = _select_tools(intent.lower(), user_prompt, agent_context)
        logger.info(
            "[DataAgent] Selected tools for intent '%s': %s (requestId=%s)",
            intent, tool_names, request_id,
        )

        # ── Execute tools (parallel where possible) ───────────────────────
        tasks = [
            self._executor.execute(
                tool_name     = name,
                args          = (tool_args or {}).get(name, {}),
                agent_context = agent_context,
                request_id    = request_id,
            )
            for name in tool_names
        ]

        tool_results: List[ToolResult] = await asyncio.gather(*tasks, return_exceptions=False)

        # ── Collect errors ────────────────────────────────────────────────
        errors = []
        for result in tool_results:
            if not result.success:
                safe_error = _safe_error_message(result)
                errors.append(safe_error)

        # ── Analytics pass (for summary questions) ─────────────────────────
        summary = None
        for result in tool_results:
            if result.success and result.data:
                records = result.data.get("results") or result.data.get("status")
                if isinstance(records, list) and len(records) > 0:
                    try:
                        summary = DataAnalyzer.summarize(records)
                    except Exception as e:
                        logger.debug("[DataAgent] Analytics failed (non-fatal): %s", e)
                elif isinstance(records, dict):
                    # Already a summary (e.g. submission.status)
                    summary = records

        # ── Build grounding context ───────────────────────────────────────
        grounding = _build_grounding_context(tool_results, summary, user_prompt)

        return DataAgentResult(
            tool_results      = list(tool_results),
            summary           = summary,
            errors            = errors,
            tools_executed    = tool_names,
            grounding_context = grounding,
        )

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        """
        Step 6: BaseAgent-compatible execute() method.
        Wraps existing run() and returns structured AgentOutput.
        """
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})

        user_goal = message.input_data.get("user_goal", message.purpose)
        agent_context = {
            k: v for k, v in message.input_data.items()
            if k not in ("user_goal", "purpose")
        }
        if not agent_context:
            agent_context = ctx.agent_context

        try:
            result = await self.run(
                intent="data_query",
                user_prompt=user_goal,
                agent_context=agent_context,
                request_id=ctx.task_id,
            )

            # Extract records for downstream agents
            all_records = []
            for tr in result.tool_results:
                if tr.success and tr.data:
                    for key in ("results", "faculty", "students", "modules", "submissions"):
                        if key in tr.data and isinstance(tr.data[key], list):
                            all_records.extend(tr.data[key])

            findings = []
            if result.summary:
                total = result.summary.get("total", 0)
                if total:
                    findings.append(f"Total records: {total}")

            for err in result.errors[:3]:
                findings.append(f"Tool error: {err}")

            return AgentOutput.success_result(
                agent=self.name,
                task_id=ctx.task_id,
                summary=f"Data retrieved via {result.tools_executed}. {len(all_records)} records found.",
                data={
                    "records": all_records,
                    "grounding_context": result.grounding_context,
                    "summary": result.summary,
                    "tools_executed": result.tools_executed,
                },
                findings=findings,
                warnings=result.errors,
                confidence=1.0 if result.has_data else 0.3,
            )
        except Exception as e:
            return AgentOutput.failure(self.name, ctx.task_id, str(e)[:120])


# ── Helpers ───────────────────────────────────────────────────────────────

def _safe_error_message(result: ToolResult) -> str:
    """Convert a ToolResult error to a user-safe message."""
    code_map = {
        ToolErrorCode.TOOL_NOT_FOUND:     "The requested data type is not available.",
        ToolErrorCode.TOOL_DENIED:        "You don't have permission to access this data.",
        ToolErrorCode.TOOL_TIMEOUT:       "Data retrieval took too long. Please try again.",
        ToolErrorCode.TOOL_NETWORK_ERROR: "Could not connect to the data service.",
        ToolErrorCode.TOOL_AUTH_DENIED:   "Authentication failed. Please refresh and try again.",
    }
    return code_map.get(result.error_code or "", "Data retrieval encountered an error.")


def _build_grounding_context(
    tool_results: List[ToolResult],
    summary: Optional[Dict[str, Any]],
    user_prompt: str,
) -> str:
    """
    Build a structured grounding context string for LLM injection.

    This is injected into the LLM system prompt so the LLM generates
    a response grounded in REAL data, not hallucinated facts.

    SECURITY: Never includes raw form data or sensitive field values.
    """
    lines = ["[DATA CONTEXT — from EduNexus live database]"]

    for result in tool_results:
        if not result.success:
            continue

        data = result.data
        if not data:
            continue

        tool = result.tool_name

        if tool == "submission.status":
            s = data if not isinstance(data, dict) or "status" not in data else data.get("status", data)
            lines.append(
                f"Submission Status: total={s.get('total', 0)}, "
                f"submitted={s.get('submitted', 0)}, "
                f"in_progress={s.get('in_progress', 0)}, "
                f"pending={s.get('pending', 0)}, "
                f"incomplete={s.get('incomplete', 0)}, "
                f"completion={s.get('completion_percentage', 0)}%"
            )

        elif tool == "submission.list":
            results = data.get("results") or []
            total   = data.get("total", len(results))
            lines.append(f"Submissions found: {total} total (showing {len(results)})")
            if results:
                # Show compact list (no raw formData)
                for r in results[:10]:
                    lines.append(
                        f"  - {r.get('module_name') or r.get('moduleName', 'Unknown')}: "
                        f"status={r.get('status', 'unknown')}, "
                        f"user={r.get('user_name') or r.get('userName', 'N/A')}"
                    )
                if total > 10:
                    lines.append(f"  ... and {total - 10} more")

        elif tool == "module.list":
            results = data.get("results") or []
            total   = data.get("total", len(results))
            lines.append(f"Modules available: {total}")
            for m in results[:10]:
                lines.append(f"  - {m.get('name') or m.get('moduleId', 'Unknown')} (id={m.get('moduleId', 'unknown')})")

        elif tool == "module.get":
            mod = data.get("module") or data
            if mod:
                fields = mod.get("fields") or []
                lines.append(
                    f"Module '{mod.get('name', 'Unknown')}' (id={mod.get('moduleId', 'unknown')}): "
                    f"{len(fields)} fields"
                )
                for f in fields[:8]:
                    lines.append(f"  - Field: {f.get('label') or f.get('name', '?')} (type={f.get('type', '?')}, required={f.get('required', False)})")

        elif tool in ("user.get_current", "faculty.get_current"):
            lines.append(
                f"Current user: {data.get('display_name') or data.get('name', 'Unknown')}, "
                f"role={data.get('role', 'unknown')}, "
                f"dept={data.get('department', 'N/A')}"
            )

        elif tool == "faculty.search":
            results = data.get("results") or []
            total   = data.get("total", len(results))
            lines.append(f"Faculty found: {total}")
            for f in results[:10]:
                lines.append(f"  - {f.get('display_name', 'Unknown')} (dept={f.get('department', 'N/A')})")

        elif tool == "academic_year.get_current":
            lines.append(
                f"Academic Year: {data.get('current_year', 'Not set')} "
                f"(type={data.get('year_type', 'unknown')})"
            )

        elif tool == "institute.get_current":
            lines.append(
                f"Institute: {data.get('display_name', 'Unknown')} "
                f"(id={data.get('institute_id', '?')}, "
                f"year={data.get('academic_year', 'N/A')})"
            )

    if summary and len(lines) > 1:
        lines.append(f"Analytics Summary: {summary}")

    if len(lines) == 1:
        lines.append("(No live data was retrieved for this request)")

    return "\n".join(lines)
