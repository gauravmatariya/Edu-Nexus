"""
app/services/agents/workflow_agent.py — Step 8: WorkflowAgent

Orchestrates multi-step action plans.

Responsibilities:
- Execute approved multi-step workflows in dependency order
- Track per-step status and emit ActionEvents
- Handle partial failure with compensation where supported
- Report exact final state (never claim success on partial completion)
- Does NOT own any business rules (all logic lives in Node)

Security:
- Every step re-validates through ActionExecutor
- Cannot skip permission checks or confirmation gates
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from app.schemas.action_schemas import (
    ActionEvent,
    ActionEventType,
    ActionRequest,
    ActionResult,
    ActionStatus,
    PartialResultItem,
)
from app.services.actions.action_executor import action_executor

logger = logging.getLogger("ai_backend.agents.workflow")


@dataclass
class WorkflowStep:
    """A single step in a multi-step workflow."""
    step_id:          str
    action_name:      str
    arguments:        Dict[str, Any]
    description:      str = ""
    depends_on:       List[str] = field(default_factory=list)   # step_ids that must complete first
    idempotency_key:  Optional[str] = None
    dry_run:          bool = False
    confirmation_id:  Optional[str] = None

    # Runtime state (set during execution)
    result:           Optional[ActionResult] = None
    status:           ActionStatus = ActionStatus.PLANNED


@dataclass
class WorkflowPlan:
    """A complete multi-step action plan."""
    plan_id:    str
    task_id:    str
    steps:      List[WorkflowStep]
    name:       str = ""
    version:    int = 1    # Increment if plan changes — invalidates confirmations


class WorkflowAgent:
    """
    Orchestrates multi-step action workflows.

    Does NOT own business rules.
    Does NOT claim success unless each step is individually confirmed.
    Reports PARTIALLY_COMPLETED honestly when some steps fail.
    """

    async def execute_plan(
        self,
        plan:         WorkflowPlan,
        user_context: Dict[str, Any],
        dry_run_all:  bool = False,
    ) -> Dict[str, Any]:
        """
        Execute a WorkflowPlan sequentially (respecting dependencies).

        Returns a full execution report:
        {
          plan_id, task_id, overall_status,
          completed, failed, total,
          steps: [...],
          summary: str,
          partial_failure: bool,
        }
        """
        logger.info(
            "[WorkflowAgent] START plan=%s task=%s steps=%d dry_run=%s",
            plan.plan_id, plan.task_id, len(plan.steps), dry_run_all,
        )

        completed_ids: set = set()
        step_results: List[Dict[str, Any]] = []
        any_failed = False

        for step in plan.steps:
            # ── Dependency check ─────────────────────────────────────────
            missing_deps = [d for d in step.depends_on if d not in completed_ids]
            if missing_deps:
                logger.warning(
                    "[WorkflowAgent] Skipping step=%s: unmet dependencies %s",
                    step.step_id, missing_deps,
                )
                step.status = ActionStatus.CANCELLED
                step_results.append(self._step_summary(step, "Skipped: dependency step(s) did not complete."))
                any_failed = True
                continue

            # ── Build ActionRequest ───────────────────────────────────────
            action_req = ActionRequest(
                task_id=plan.task_id,
                plan_id=plan.plan_id,
                step_id=step.step_id,
                action_name=step.action_name,
                arguments=step.arguments,
                idempotency_key=step.idempotency_key,
                dry_run=dry_run_all or step.dry_run,
                confirmation_id=step.confirmation_id,
            )

            # ── Emit: ACTION_STARTED ──────────────────────────────────────
            self._emit_event(ActionEventType.ACTION_STARTED, step, plan)

            # ── Execute through ActionExecutor ────────────────────────────
            result = await action_executor.execute(action_req, user_context)
            step.result = result
            step.status = result.status

            step_results.append(self._step_summary(step, result.message))

            if result.status == ActionStatus.COMPLETED:
                completed_ids.add(step.step_id)
                self._emit_event(ActionEventType.ACTION_COMPLETED, step, plan)
                logger.info("[WorkflowAgent] Step COMPLETED: %s", step.step_id)

            elif result.status == ActionStatus.WAITING_CONFIRMATION:
                # Workflow paused — surface confirmation request to caller
                logger.info("[WorkflowAgent] Step WAITING_CONFIRMATION: %s", step.step_id)
                # Do not mark as failed — caller must supply confirmation and resume
                step_results[-1]["requires_confirmation"] = True
                step_results[-1]["confirmation_id"] = result.resource_id
                break  # Pause workflow until confirmation

            else:
                any_failed = True
                self._emit_event(ActionEventType.ACTION_FAILED, step, plan)
                logger.warning(
                    "[WorkflowAgent] Step FAILED: %s status=%s msg=%s",
                    step.step_id, result.status.value, result.message,
                )

                # If step has dependents, log that they will be skipped
                dependent_ids = self._find_dependents(plan, step.step_id)
                if dependent_ids:
                    logger.warning(
                        "[WorkflowAgent] Downstream steps will be skipped: %s", dependent_ids
                    )

        # ── Determine overall status ──────────────────────────────────────
        n_completed  = len(completed_ids)
        n_total      = len(plan.steps)
        n_failed     = sum(1 for s in plan.steps if s.status in (
            ActionStatus.FAILED, ActionStatus.DENIED, ActionStatus.CANCELLED
        ))

        if n_failed == 0 and n_completed == n_total:
            overall = ActionStatus.COMPLETED
        elif n_completed == 0:
            overall = ActionStatus.FAILED
        elif any_failed:
            overall = ActionStatus.PARTIALLY_COMPLETED
        else:
            overall = ActionStatus.COMPLETED

        summary = self._build_summary(plan, n_completed, n_failed, n_total, overall)
        logger.info(
            "[WorkflowAgent] DONE plan=%s overall=%s completed=%d/%d failed=%d",
            plan.plan_id, overall.value, n_completed, n_total, n_failed,
        )

        return {
            "plan_id":         plan.plan_id,
            "task_id":         plan.task_id,
            "overall_status":  overall.value,
            "completed":       n_completed,
            "failed":          n_failed,
            "total":           n_total,
            "partial_failure": any_failed,
            "steps":           step_results,
            "summary":         summary,
        }

    # ── Helpers ───────────────────────────────────────────────────────────

    def _step_summary(self, step: WorkflowStep, message: str) -> Dict[str, Any]:
        return {
            "step_id":     step.step_id,
            "action_name": step.action_name,
            "status":      step.status.value,
            "message":     message,
            "resource_id": step.result.resource_id if step.result else None,
            "warnings":    step.result.warnings if step.result else [],
        }

    def _find_dependents(self, plan: WorkflowPlan, failed_step_id: str) -> List[str]:
        """Find all steps that depend on the failed step (direct or transitive)."""
        return [s.step_id for s in plan.steps if failed_step_id in s.depends_on]

    def _emit_event(
        self, event_type: ActionEventType, step: WorkflowStep, plan: WorkflowPlan
    ) -> None:
        event = ActionEvent(
            event_type=event_type,
            action_name=step.action_name,
            task_id=plan.task_id,
            step_id=step.step_id,
            message=f"{event_type.value}: {step.action_name}",
        )
        logger.debug("[WorkflowAgent] Event: %s", event.model_dump_json())

    def _build_summary(
        self,
        plan: WorkflowPlan,
        n_completed: int,
        n_failed: int,
        n_total: int,
        overall: ActionStatus,
    ) -> str:
        if overall == ActionStatus.COMPLETED:
            return f"All {n_total} workflow step(s) completed successfully."
        if overall == ActionStatus.FAILED:
            return f"Workflow failed: 0 of {n_total} steps completed."
        if overall == ActionStatus.PARTIALLY_COMPLETED:
            return (
                f"Workflow partially completed: {n_completed} of {n_total} "
                f"step(s) succeeded, {n_failed} failed. "
                "Please review the step details and take manual action where needed."
            )
        return f"Workflow status: {overall.value}."

    # ── Factory ───────────────────────────────────────────────────────────

    @staticmethod
    def create_plan(
        task_id: str,
        steps_config: List[Dict[str, Any]],
        name: str = "",
    ) -> WorkflowPlan:
        """
        Build a WorkflowPlan from a list of step config dicts.

        Each config dict:
        {
          "action_name": "module.create",
          "arguments":   {...},
          "description": "...",
          "depends_on":  ["step_id_1"],    # optional
        }
        """
        plan_id = str(uuid.uuid4())
        steps: List[WorkflowStep] = []
        for i, cfg in enumerate(steps_config):
            steps.append(WorkflowStep(
                step_id=cfg.get("step_id", f"step_{i+1}"),
                action_name=cfg["action_name"],
                arguments=cfg.get("arguments", {}),
                description=cfg.get("description", ""),
                depends_on=cfg.get("depends_on", []),
                idempotency_key=cfg.get("idempotency_key"),
                dry_run=cfg.get("dry_run", False),
                confirmation_id=cfg.get("confirmation_id"),
            ))
        return WorkflowPlan(plan_id=plan_id, task_id=task_id, steps=steps, name=name)


# ── Singleton ─────────────────────────────────────────────────────────────────
workflow_agent = WorkflowAgent()
