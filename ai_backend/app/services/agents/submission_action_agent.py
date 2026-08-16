"""
app/services/agents/submission_action_agent.py — Step 8: SubmissionActionAgent

Controlled submission write operations.

Capabilities:
  - submission.save_progress  → PUT /api/assigned-modules/:id/progress (via internal)
  - submission.submit         → PUT /api/assigned-modules/:id/submit   (via internal)

Status transition guard:
  - save_progress: pending|in_progress → in_progress  (reversible)
  - submit:        pending|in_progress → submitted      (IRREVERSIBLE)

No un-submit capability exists — Node enforces this at DB level.
Post-submit verification: re-reads assignment to confirm status == "submitted".
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from app.schemas.action_schemas import ActionRequest, ActionResult, ActionStatus

logger = logging.getLogger("ai_backend.agents.submission_action")


class SubmissionActionAgent:
    """
    Controlled submission write agent.

    Authorization: User must own the assignment (enforced server-side by Node).
    Un-submit: NOT AVAILABLE — once submitted, the AI cannot un-submit.
    Confirmation: Required before submission (MEDIUM risk).
    """

    # ── submission.save_progress ──────────────────────────────────────────

    async def save_progress(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        assignment_id: str,
        form_data: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Save partial form data for a user's assigned module.

        LOW risk — no confirmation required.
        Idempotent: repeated saves overwrite with latest value.
        Cannot be used on already-submitted assignments (Node enforces this).
        """
        from app.services.actions.action_executor import action_executor

        if not assignment_id or not assignment_id.strip():
            return ActionResult(
                success=False, action="submission.save_progress",
                status=ActionStatus.FAILED,
                message="assignment_id is required.",
            )
        if not isinstance(form_data, dict):
            return ActionResult(
                success=False, action="submission.save_progress",
                status=ActionStatus.FAILED,
                message="form_data must be a dictionary of field values.",
            )

        plan_id  = str(uuid.uuid4())
        idem_key = idempotency_key or f"progress_{assignment_id}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="save_progress_1",
            action_name="submission.save_progress",
            arguments={
                "assignment_id": assignment_id.strip(),
                "form_data":     form_data,
            },
            idempotency_key=idem_key,
            dry_run=False,
            confirmation_id=None,  # LOW risk — no confirmation
        )

        result = await action_executor.execute(req, user_context)
        logger.info(
            "[SubmissionActionAgent] save_progress assignment=%s status=%s",
            assignment_id, result.status.value,
        )
        return result

    # ── submission.submit ─────────────────────────────────────────────────

    async def submit_assignment(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        assignment_id: str,
        form_data: Dict[str, Any],
        confirmation_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Submit a completed module assignment. IRREVERSIBLE.

        MEDIUM risk — confirmation is required before execution.
        Idempotent: Node returns a friendly error on re-submission.
        Post-submit: Node runs intelligent validation and returns warnings.

        If confirmation is not provided → returns WAITING_CONFIRMATION with preview.
        """
        from app.services.actions.action_executor import action_executor

        if not assignment_id or not assignment_id.strip():
            return ActionResult(
                success=False, action="submission.submit",
                status=ActionStatus.FAILED,
                message="assignment_id is required.",
            )
        if not isinstance(form_data, dict):
            return ActionResult(
                success=False, action="submission.submit",
                status=ActionStatus.FAILED,
                message="form_data must be a dictionary of field values.",
            )

        # Build a preview of what will be submitted for the confirmation summary
        field_count  = len(form_data)
        filled_count = sum(1 for v in form_data.values() if v is not None and str(v).strip())

        plan_id  = str(uuid.uuid4())
        idem_key = idempotency_key or f"submit_{assignment_id}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="submit_1",
            action_name="submission.submit",
            arguments={
                "assignment_id": assignment_id.strip(),
                "form_data":     form_data,
            },
            idempotency_key=idem_key,
            dry_run=False,
            confirmation_id=confirmation_id,
        )

        result = await action_executor.execute(req, user_context)
        logger.info(
            "[SubmissionActionAgent] submit assignment=%s status=%s filled_fields=%d/%d",
            assignment_id, result.status.value, filled_count, field_count,
        )

        # Surface any validation warnings from Node to the user
        if result.success and result.warnings:
            result.message += (
                f"\n\nValidation warnings ({len(result.warnings)}):\n"
                + "\n".join(f"  • {w}" if isinstance(w, str) else f"  • {w.get('message', str(w))}"
                            for w in result.warnings)
            )

        return result

    # ── AI-Assisted autofill + save flow ──────────────────────────────────

    async def autofill_and_save(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        assignment_id: str,
        filled_form_data: Dict[str, Any],
        auto_submit: bool = False,
        submit_confirmation_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Two-phase operation:
        Phase 1: Save progress (autofilled data)
        Phase 2: Submit (only if auto_submit=True and confirmation provided)

        Returns a combined result dict.
        """
        save_result = await self.save_progress(
            user_context=user_context,
            task_id=task_id,
            assignment_id=assignment_id,
            form_data=filled_form_data,
        )

        response = {
            "save_result":   save_result.model_dump(),
            "submit_result": None,
            "overall_status": save_result.status.value,
        }

        if not save_result.success:
            response["overall_status"] = "SAVE_FAILED"
            return response

        if auto_submit:
            submit_result = await self.submit_assignment(
                user_context=user_context,
                task_id=task_id,
                assignment_id=assignment_id,
                form_data=filled_form_data,
                confirmation_id=submit_confirmation_id,
            )
            response["submit_result"]  = submit_result.model_dump()
            response["overall_status"] = submit_result.status.value
        else:
            response["overall_status"] = "SAVED_PENDING_SUBMISSION"
            response["message"] = (
                "Form data has been saved. When you are ready to submit, confirm the action."
            )

        return response


# ── Singleton ─────────────────────────────────────────────────────────────────
submission_action_agent = SubmissionActionAgent()
