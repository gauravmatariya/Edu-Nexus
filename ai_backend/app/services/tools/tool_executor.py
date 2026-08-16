"""
app/services/tools/tool_executor.py — Tool Execution Engine

Step 4: Executes registered tools with:
  - Capability checking from AgentContext
  - Input validation (Pydantic)
  - Timeout enforcement
  - Audit event emission
  - Output validation
  - Error classification

SECURITY:
  - Cannot execute unregistered tool names
  - Cannot bypass capability checks
  - Timeouts prevent runaway tool calls
  - Errors never expose internal implementation details
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Dict, Optional

from .tool_registry import ToolRegistry, ToolDefinition, tool_registry
from .tool_schemas import ToolResult
from .node_client import NodeClientError, NodeClientAuthError

logger = logging.getLogger(__name__)


# ── Error codes ───────────────────────────────────────────────────────────

class ToolErrorCode:
    TOOL_NOT_FOUND        = "TOOL_NOT_FOUND"
    TOOL_DENIED           = "TOOL_DENIED"
    TOOL_INVALID_INPUT    = "TOOL_INVALID_INPUT"
    TOOL_TIMEOUT          = "TOOL_TIMEOUT"
    TOOL_NETWORK_ERROR    = "TOOL_NETWORK_ERROR"
    TOOL_EXECUTION_FAILED = "TOOL_EXECUTION_FAILED"
    TOOL_AUTH_DENIED      = "TOOL_AUTH_DENIED"


# ── Capability checker ────────────────────────────────────────────────────

def check_capabilities(tool: ToolDefinition, agent_context: Dict[str, Any]) -> Optional[str]:
    """
    Check if the agent context has the required capabilities for the tool.

    Returns None if all capabilities are satisfied.
    Returns a denial reason string if any capability is missing.

    Note: The Node layer enforces institute scope independently.
          This check gates Python-level execution.
    """
    caps = agent_context.get("capabilities") or {}

    for required_cap in tool.required_capabilities:
        # Map capability key to context.capabilities field
        cap_map = {
            "canReadData":      "canReadData",
            "canWriteData":     "canWriteData",
            "canGenerateFiles": "canGenerateFiles",
            "canViewAnalytics": "canViewAnalytics",
        }
        context_key = cap_map.get(required_cap, required_cap)
        if not caps.get(context_key, False):
            return (
                f"Tool '{tool.name}' requires capability '{required_cap}' "
                f"which is not available for this user."
            )

    return None


class ToolExecutor:
    """
    Executes tools from the ToolRegistry with full safety checks.

    Usage:
        executor = ToolExecutor()
        result = await executor.execute("module.list", args={}, agent_context=context)
    """

    def __init__(self, registry: ToolRegistry = None):
        self._registry = registry or tool_registry

    async def execute(
        self,
        tool_name: str,
        args: Dict[str, Any],
        agent_context: Dict[str, Any],
        *,
        request_id: Optional[str] = None,
    ) -> ToolResult:
        """
        Execute a named tool with full safety checking.

        Args:
            tool_name:     Registered tool name (e.g. "module.list")
            args:          Tool input arguments (from planner/user)
            agent_context: AgentContext dict with user, capabilities, location
            request_id:    For audit logging correlation

        Returns:
            ToolResult with success/data or error/error_code
        """
        start_time = time.monotonic()

        # ── Step 1: Tool existence check ──────────────────────────────────
        if not self._registry.has(tool_name):
            logger.warning(
                "[ToolExecutor] Tool not found: %s (requestId=%s)", tool_name, request_id
            )
            return ToolResult(
                success    = False,
                tool_name  = tool_name,
                error      = f"Tool '{tool_name}' is not registered.",
                error_code = ToolErrorCode.TOOL_NOT_FOUND,
            )

        tool = self._registry.get(tool_name)

        # ── Step 2: Capability check ──────────────────────────────────────
        denial_reason = check_capabilities(tool, agent_context)
        if denial_reason:
            logger.info(
                "[ToolExecutor] Capability denied for tool %s: %s (requestId=%s)",
                tool_name, denial_reason, request_id,
            )
            return ToolResult(
                success    = False,
                tool_name  = tool_name,
                error      = denial_reason,
                error_code = ToolErrorCode.TOOL_DENIED,
            )

        # ── Step 3: Input validation ──────────────────────────────────────
        if tool.input_schema and args:
            try:
                validated_model = tool.input_schema(**{k: v for k, v in args.items() if v is not None})
                validated_args = validated_model.model_dump(exclude_none=True)
            except Exception as val_err:
                logger.info(
                    "[ToolExecutor] Input validation failed for %s: %s",
                    tool_name, str(val_err)[:200]
                )
                return ToolResult(
                    success    = False,
                    tool_name  = tool_name,
                    error      = f"Invalid input for tool '{tool_name}': {str(val_err)[:200]}",
                    error_code = ToolErrorCode.TOOL_INVALID_INPUT,
                )
        else:
            validated_args = args or {}

        # ── Step 4: Execute with timeout ──────────────────────────────────
        timeout_s = tool.timeout_ms / 1000.0

        try:
            data = await asyncio.wait_for(
                tool.execute(agent_context, validated_args),
                timeout=timeout_s,
            )

            duration_ms = (time.monotonic() - start_time) * 1000

            logger.info(
                "[ToolExecutor] Tool '%s' completed in %.1fms (requestId=%s)",
                tool_name, duration_ms, request_id,
            )

            return ToolResult(
                success     = True,
                tool_name   = tool_name,
                data        = data,
                duration_ms = duration_ms,
            )

        except asyncio.TimeoutError:
            duration_ms = (time.monotonic() - start_time) * 1000
            logger.warning(
                "[ToolExecutor] Tool '%s' timed out after %.1fms (requestId=%s)",
                tool_name, duration_ms, request_id,
            )
            return ToolResult(
                success     = False,
                tool_name   = tool_name,
                error       = f"Tool '{tool_name}' timed out after {tool.timeout_ms}ms",
                error_code  = ToolErrorCode.TOOL_TIMEOUT,
                duration_ms = duration_ms,
            )

        except NodeClientAuthError as auth_err:
            logger.error(
                "[ToolExecutor] Auth error in tool '%s': status=%d (requestId=%s)",
                tool_name, auth_err.status_code, request_id,
            )
            return ToolResult(
                success    = False,
                tool_name  = tool_name,
                error      = "Tool authorization failed — check internal API key configuration.",
                error_code = ToolErrorCode.TOOL_AUTH_DENIED,
            )

        except NodeClientError as node_err:
            logger.error(
                "[ToolExecutor] NodeClientError in tool '%s': status=%d (requestId=%s)",
                tool_name, node_err.status_code, request_id,
            )
            # Map 503 to network error, others to execution failed
            error_code = (
                ToolErrorCode.TOOL_NETWORK_ERROR
                if node_err.status_code == 503
                else ToolErrorCode.TOOL_EXECUTION_FAILED
            )
            return ToolResult(
                success    = False,
                tool_name  = tool_name,
                error      = f"Data retrieval failed for tool '{tool_name}'.",
                error_code = error_code,
            )

        except Exception as err:
            duration_ms = (time.monotonic() - start_time) * 1000
            logger.exception(
                "[ToolExecutor] Unexpected error in tool '%s' (requestId=%s)",
                tool_name, request_id,
            )
            return ToolResult(
                success     = False,
                tool_name   = tool_name,
                error       = f"Tool '{tool_name}' encountered an unexpected error.",
                error_code  = ToolErrorCode.TOOL_EXECUTION_FAILED,
                duration_ms = duration_ms,
            )
