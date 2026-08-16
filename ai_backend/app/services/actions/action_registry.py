"""
app/services/actions/action_registry.py — Action Tool Registry.

Central registry for all controlled write actions.  Separates READ tools
(registered in the existing ToolRegistry) from ACTION tools.

Key rules:
- read_only is ALWAYS False for action tools.
- Risk level is immutable after registration.
- The LLM may read descriptions but cannot alter definitions.
"""

from __future__ import annotations

import logging
from typing import Dict, Optional

from app.schemas.action_schemas import ActionToolDefinition, RiskLevel

logger = logging.getLogger("ai_backend.actions.registry")


class ActionRegistry:
    """
    Registry for ACTION tools (write-capable, risk-classified).

    Distinct from the read-only ToolRegistry from Step 4.
    """

    def __init__(self) -> None:
        self._tools: Dict[str, ActionToolDefinition] = {}

    def register(self, definition: ActionToolDefinition) -> None:
        """Register an action tool definition."""
        if definition.read_only:
            raise ValueError(
                f"Cannot register '{definition.name}' as an action tool: read_only=True. "
                "Use the read-only ToolRegistry instead."
            )
        if definition.name in self._tools:
            logger.warning(
                "[ActionRegistry] Overwriting existing tool definition: %s", definition.name
            )
        self._tools[definition.name] = definition
        logger.info(
            "[ActionRegistry] Registered action tool: %s (risk=%s, confirm=%s)",
            definition.name,
            definition.risk_level.value,
            definition.requires_confirmation,
        )

    def get(self, name: str) -> Optional[ActionToolDefinition]:
        """Return tool definition or None if not found."""
        return self._tools.get(name)

    def require(self, name: str) -> ActionToolDefinition:
        """Return tool definition or raise KeyError."""
        tool = self._tools.get(name)
        if not tool:
            raise KeyError(f"Action tool not found in registry: '{name}'")
        return tool

    def all_tools(self) -> Dict[str, ActionToolDefinition]:
        """Return all registered tools (read-only view)."""
        return dict(self._tools)

    def tools_by_risk(self, risk_level: RiskLevel) -> Dict[str, ActionToolDefinition]:
        """Return all tools at a given risk level."""
        return {k: v for k, v in self._tools.items() if v.risk_level == risk_level}

    def is_registered(self, name: str) -> bool:
        return name in self._tools

    def describe(self) -> str:
        """Return a compact human-readable summary for debugging/logging."""
        lines = [f"ActionRegistry: {len(self._tools)} tools registered"]
        for name, tool in sorted(self._tools.items()):
            lines.append(
                f"  {name} | risk={tool.risk_level.value} | confirm={tool.requires_confirmation} "
                f"| dry_run={tool.supports_dry_run} | idempotent={tool.supports_idempotency}"
            )
        return "\n".join(lines)


# ── Singleton ─────────────────────────────────────────────────────────────────

action_registry = ActionRegistry()
