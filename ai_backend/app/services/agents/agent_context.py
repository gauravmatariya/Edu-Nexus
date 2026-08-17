"""
app/services/agents/agent_context.py — Shared Multi-Agent Context Types

Defines the structured contracts that all agents use:
  - TaskContext: scoped execution context for one user goal
  - TaskBudget: execution limits preventing runaway loops
  - AgentMessage: structured input passed between agents
  - AgentOutput: structured result returned by any agent
  - AgentEvent: event emitted during task execution

Security:
  - TaskContext.agent_context contains only scoped user metadata (no DB handles)
  - result_cache is task-scoped — never shared across users or tasks
  - No agent can access another user's context
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional


# ── Task Budget ───────────────────────────────────────────────────────────────

@dataclass
class TaskBudget:
    """
    Hard limits for a task execution.
    
    All agents check budget before each operation.
    Exceeding any limit raises BudgetExceededError immediately.
    """
    max_steps: int
    max_model_calls: int
    max_tool_calls: int
    max_agent_calls: int
    
    # Mutable counters (incremented during execution)
    steps_used: int = 0
    model_calls_used: int = 0
    tool_calls_used: int = 0
    agent_calls_used: int = 0
    
    # Step 10 Repair Limits
    max_repair_attempts: int = 2
    max_replan_attempts: int = 1
    repair_attempts_used: int = 0
    replan_attempts_used: int = 0
    
    def can_step(self) -> bool:
        return self.steps_used < self.max_steps
    
    def can_model_call(self) -> bool:
        return self.model_calls_used < self.max_model_calls
    
    def can_tool_call(self) -> bool:
        return self.tool_calls_used < self.max_tool_calls
    
    def can_agent_call(self) -> bool:
        return self.agent_calls_used < self.max_agent_calls
    
    def consume_step(self):
        self.steps_used += 1
        if self.steps_used > self.max_steps:
            raise BudgetExceededError(f"Task budget: max_steps={self.max_steps} exceeded")
    
    def consume_model_call(self):
        self.model_calls_used += 1
        if self.model_calls_used > self.max_model_calls:
            raise BudgetExceededError(f"Task budget: max_model_calls={self.max_model_calls} exceeded")
    
    def consume_tool_call(self):
        self.tool_calls_used += 1
        if self.tool_calls_used > self.max_tool_calls:
            raise BudgetExceededError(f"Task budget: max_tool_calls={self.max_tool_calls} exceeded")
    
    def consume_agent_call(self):
        self.agent_calls_used += 1
        if self.agent_calls_used > self.max_agent_calls:
            raise BudgetExceededError(f"Task budget: max_agent_calls={self.max_agent_calls} exceeded")
    
    def can_repair(self) -> bool:
        return self.repair_attempts_used < self.max_repair_attempts
    
    def can_replan(self) -> bool:
        return self.replan_attempts_used < self.max_replan_attempts
    
    def consume_repair_attempt(self):
        self.repair_attempts_used += 1
        if self.repair_attempts_used > self.max_repair_attempts:
            raise BudgetExceededError(f"Task budget: max_repair_attempts={self.max_repair_attempts} exceeded")
    
    def consume_replan_attempt(self):
        self.replan_attempts_used += 1
        if self.replan_attempts_used > self.max_replan_attempts:
            raise BudgetExceededError(f"Task budget: max_replan_attempts={self.max_replan_attempts} exceeded")
    
    def remaining(self) -> Dict[str, int]:
        return {
            "steps": self.max_steps - self.steps_used,
            "model_calls": self.max_model_calls - self.model_calls_used,
            "tool_calls": self.max_tool_calls - self.tool_calls_used,
            "agent_calls": self.max_agent_calls - self.agent_calls_used,
        }
    
    def usage_summary(self) -> Dict[str, Any]:
        return {
            "steps_used": self.steps_used,
            "model_calls_used": self.model_calls_used,
            "tool_calls_used": self.tool_calls_used,
            "agent_calls_used": self.agent_calls_used,
            "max_steps": self.max_steps,
            "max_model_calls": self.max_model_calls,
            "max_tool_calls": self.max_tool_calls,
            "max_agent_calls": self.max_agent_calls,
            "repair_attempts_used": self.repair_attempts_used,
            "replan_attempts_used": self.replan_attempts_used,
        }


class BudgetExceededError(Exception):
    """Raised when any task budget limit is exceeded."""
    pass


# ── Agent Events ──────────────────────────────────────────────────────────────

class AgentEventType(str, Enum):
    TASK_STARTED     = "TASK_STARTED"
    AGENT_SELECTED   = "AGENT_SELECTED"
    AGENT_STARTED    = "AGENT_STARTED"
    AGENT_WAITING    = "AGENT_WAITING"      # Waiting on dependency
    AGENT_COMPLETED  = "AGENT_COMPLETED"
    AGENT_FAILED     = "AGENT_FAILED"
    TOOL_CALLED      = "TOOL_CALLED"
    MODEL_CALLED     = "MODEL_CALLED"
    BUDGET_WARNING   = "BUDGET_WARNING"
    VALIDATION_START = "VALIDATION_START"
    VALIDATION_DONE  = "VALIDATION_DONE"
    TASK_COMPLETED   = "TASK_COMPLETED"
    TASK_FAILED      = "TASK_FAILED"
    VERIFICATION_STARTED = "VERIFICATION_STARTED"
    VERIFICATION_COMPLETED = "VERIFICATION_COMPLETED"
    VERIFICATION_FAILED = "VERIFICATION_FAILED"
    REPAIR_STARTED   = "REPAIR_STARTED"
    REPAIR_COMPLETED = "REPAIR_COMPLETED"
    REPLAN_STARTED   = "REPLAN_STARTED"
    CHECKPOINT_SAVED = "CHECKPOINT_SAVED"
    RECONCILIATION_STARTED = "RECONCILIATION_STARTED"


@dataclass
class AgentEvent:
    event_type: AgentEventType
    agent: str
    task_id: str
    timestamp: float = field(default_factory=time.time)
    data: Optional[Dict[str, Any]] = None


# ── Task Context ──────────────────────────────────────────────────────────────

@dataclass
class TaskContext:
    """
    Scoped execution context for a single user goal.
    
    Security constraints:
    - agent_context: contains only user metadata (capabilities, role, institute_id)
      — never DB handles, raw collections, or admin credentials
    - result_cache: task-scoped dict, never shared between tasks or users
    - task_id: unique per request for observability
    """
    task_id: str
    user_goal: str
    agent_context: Dict[str, Any]   # Scoped: {user_id, institute_id, capabilities, workspace_path, ...}
    budget: TaskBudget
    result_cache: Dict[str, Any] = field(default_factory=dict)  # task-scoped, not cross-user
    events: List[AgentEvent] = field(default_factory=list)
    created_at: float = field(default_factory=time.time)
    
    def emit(self, event_type: AgentEventType, agent: str, data: Optional[Dict] = None):
        """Append an event to the task event log."""
        self.events.append(AgentEvent(
            event_type=event_type, agent=agent,
            task_id=self.task_id, data=data
        ))
    
    def cache_get(self, key: str) -> Optional[Any]:
        return self.result_cache.get(key)
    
    def cache_set(self, key: str, value: Any):
        """Cache a result within this task. Keys should be descriptive (e.g. 'data:faculty:list')."""
        self.result_cache[key] = value
    
    def to_summary(self) -> Dict[str, Any]:
        return {
            "task_id": self.task_id,
            "goal_preview": self.user_goal[:80] + "..." if len(self.user_goal) > 80 else self.user_goal,
            "budget_usage": self.budget.usage_summary(),
            "events_count": len(self.events),
            "cache_keys": list(self.result_cache.keys()),
            "elapsed_s": round(time.time() - self.created_at, 2),
        }


def make_task_context(
    user_goal: str,
    agent_context: Dict[str, Any],
    complexity: str = "moderate",
) -> TaskContext:
    """
    Factory: creates a TaskContext with appropriate budget for the given complexity.
    Budget values come from settings (no hard-coding).
    """
    from app.core.config import settings
    
    budget_map = {
        "simple": TaskBudget(
            max_steps=5,
            max_model_calls=settings.BUDGET_SIMPLE_MAX_MODEL_CALLS,
            max_tool_calls=6,
            max_agent_calls=3,
        ),
        "moderate": TaskBudget(
            max_steps=10,
            max_model_calls=settings.BUDGET_MODERATE_MAX_MODEL_CALLS,
            max_tool_calls=12,
            max_agent_calls=6,
        ),
        "complex": TaskBudget(
            max_steps=settings.AGENT_MAX_STEPS,
            max_model_calls=settings.BUDGET_COMPLEX_MAX_MODEL_CALLS,
            max_tool_calls=settings.AGENT_MAX_TOOL_CALLS,
            max_agent_calls=settings.AGENT_MAX_AGENT_CALLS,
        ),
        "critical": TaskBudget(
            max_steps=settings.AGENT_MAX_STEPS,
            max_model_calls=settings.BUDGET_CRITICAL_MAX_MODEL_CALLS,
            max_tool_calls=settings.AGENT_MAX_TOOL_CALLS,
            max_agent_calls=settings.AGENT_MAX_AGENT_CALLS,
        ),
    }
    
    budget = budget_map.get(complexity, budget_map["moderate"])
    return TaskContext(
        task_id=str(uuid.uuid4())[:16],
        user_goal=user_goal,
        agent_context=agent_context,
        budget=budget,
    )


# ── Agent Message ─────────────────────────────────────────────────────────────

@dataclass
class AgentMessage:
    """
    Structured request passed from the Supervisor (or one agent) to another.
    
    All fields are explicit — no raw user input is forwarded without sanitization.
    """
    task_id: str
    from_agent: str
    to_agent: str
    purpose: str                          # Human-readable description of what's needed
    input_data: Dict[str, Any]            # Validated, structured input for the target agent
    required_capabilities: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)
    
    @staticmethod
    def create(
        task_id: str,
        from_agent: str,
        to_agent: str,
        purpose: str,
        input_data: Dict[str, Any],
        required_capabilities: List[str] = None,
    ) -> "AgentMessage":
        return AgentMessage(
            task_id=task_id,
            from_agent=from_agent,
            to_agent=to_agent,
            purpose=purpose,
            input_data=input_data,
            required_capabilities=required_capabilities or [],
        )


# ── Agent Output ──────────────────────────────────────────────────────────────

@dataclass
class AgentOutput:
    """
    Structured result returned by any agent.
    
    Confidence is computed from actual results, not fabricated.
    Warnings and findings are explicit lists — not embedded in summary text.
    """
    success: bool
    agent: str
    task_id: str
    summary: str                          # One-sentence summary
    data: Optional[Dict[str, Any]] = None # Structured result data
    findings: List[str] = field(default_factory=list)  # Key factual findings
    warnings: List[str] = field(default_factory=list)  # Caveats, missing data, etc.
    confidence: float = 0.0               # 0.0–1.0, computed from actual results
    error: Optional[str] = None           # Error message if success=False
    model_calls_used: int = 0             # For budget accounting
    tool_calls_used: int = 0             # For budget accounting
    
    @staticmethod
    def failure(agent: str, task_id: str, error: str) -> "AgentOutput":
        return AgentOutput(
            success=False, agent=agent, task_id=task_id,
            summary=f"{agent} failed: {error}", error=error, confidence=0.0
        )
    
    @staticmethod
    def success_result(
        agent: str, task_id: str, summary: str,
        data: Dict = None, findings: List[str] = None,
        warnings: List[str] = None, confidence: float = 1.0,
    ) -> "AgentOutput":
        return AgentOutput(
            success=True, agent=agent, task_id=task_id,
            summary=summary, data=data or {},
            findings=findings or [], warnings=warnings or [],
            confidence=confidence,
        )
    
    def to_dict(self) -> Dict[str, Any]:
        return {
            "success": self.success,
            "agent": self.agent,
            "task_id": self.task_id,
            "summary": self.summary,
            "data": self.data,
            "findings": self.findings,
            "warnings": self.warnings,
            "confidence": self.confidence,
            "error": self.error,
        }
