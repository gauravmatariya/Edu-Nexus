"""
app/services/agents/module_action_agent.py — Step 8: ModuleActionAgent

Controlled module write operations.

Capabilities (matching confirmed Node.js endpoints):
  - module.create  → POST /internal/ai/action/module/create
  - module.update  → POST /internal/ai/action/module/update
  - module.send    → POST /internal/ai/action/module/send

Each operation:
1. Validates preconditions (via read tools)
2. Delegates execution through ActionExecutor (which handles confirmation + risk)
3. Performs post-action verification
4. Reports exact result (COMPLETED, PARTIALLY_COMPLETED, FAILED, DENIED)

Does NOT implement module deletion — EduNexus uses a Recycle Bin workflow.
Direct deletion is NOT exposed to the AI.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from app.schemas.action_schemas import ActionRequest, ActionResult, ActionStatus
from app.services.actions.action_executor import action_executor

logger = logging.getLogger("ai_backend.agents.module_action")


class ModuleActionAgent:
    """
    Controlled module write agent.

    Authorization: All operations require institute_admin or above.
    Institute scope: Enforced server-side by Node — never from LLM args.
    Recycle Bin: Module deletion is NOT implemented — use manual admin UI.
    """

    # ── module.create ─────────────────────────────────────────────────────

    async def create_module(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        name: str,
        fields: List[Dict[str, Any]],
        icon: str = "📋",
        role_access: Optional[List[str]] = None,
        description: str = "",
        dry_run: bool = False,
        confirmation_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Create a new EduNexus module.

        Precondition: name and at least one field required.
        Side effects (on real execution): notifications sent to institute faculty.
        Dry-run: shows field count, validated fields, faculty notification count.
        """
        if not name or not name.strip():
            return ActionResult(
                success=False, action="module.create",
                status=ActionStatus.FAILED,
                message="Module name is required.",
            )
        if not fields or len(fields) == 0:
            return ActionResult(
                success=False, action="module.create",
                status=ActionStatus.FAILED,
                message="At least one field is required to create a module.",
            )

        plan_id = str(uuid.uuid4())
        idem_key = idempotency_key or f"module_create_{user_context.get('userId', '')}_{name.strip()[:40].replace(' ', '_')}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="module_create_1",
            action_name="module.create",
            arguments={
                "name":        name.strip(),
                "icon":        icon,
                "fields":      fields,
                "role_access": role_access or ["faculty", "student"],
                "description": description,
            },
            idempotency_key=idem_key,
            dry_run=dry_run,
            confirmation_id=confirmation_id,
        )

        result = await action_executor.execute(req, user_context)
        self._log_result("module.create", result, name)
        return result

    # ── module.update ─────────────────────────────────────────────────────

    async def update_module(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        module_id: str,
        updates: Dict[str, Any],
        dry_run: bool = False,
        confirmation_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Update an existing module's metadata or fields.

        Cascades to all existing AssignedModule records (via Node).
        Only custom (non-default) modules can be updated.
        """
        if not module_id or not module_id.strip():
            return ActionResult(
                success=False, action="module.update",
                status=ActionStatus.FAILED,
                message="module_id is required.",
            )

        # Remove blocked fields the LLM may have injected
        safe_updates = {
            k: v for k, v in updates.items()
            if k in ("name", "icon", "description", "role_access", "fields")
        }
        if not safe_updates:
            return ActionResult(
                success=False, action="module.update",
                status=ActionStatus.FAILED,
                message="No valid update fields provided. Allowed: name, icon, description, role_access, fields.",
            )

        plan_id = str(uuid.uuid4())
        idem_key = idempotency_key or f"module_update_{module_id}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="module_update_1",
            action_name="module.update",
            arguments={"module_id": module_id.strip(), **safe_updates},
            idempotency_key=idem_key,
            dry_run=dry_run,
            confirmation_id=confirmation_id,
        )

        result = await action_executor.execute(req, user_context)
        self._log_result("module.update", result, module_id)
        return result

    # ── module.send ───────────────────────────────────────────────────────

    async def send_module(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        module_id: str,
        target_roles: Optional[List[str]] = None,
        dry_run: bool = False,
        confirmation_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Assign (send) a module to eligible institute users.

        Idempotent: Node skips users who already have the assignment.
        Always requires confirmation (HIGH risk).
        Dry-run: shows how many users would be assigned.
        """
        if not module_id or not module_id.strip():
            return ActionResult(
                success=False, action="module.send",
                status=ActionStatus.FAILED,
                message="module_id is required.",
            )

        valid_roles = [r for r in (target_roles or ["faculty"]) if r in ("faculty", "student")]
        if not valid_roles:
            return ActionResult(
                success=False, action="module.send",
                status=ActionStatus.FAILED,
                message="target_roles must contain at least one of: faculty, student.",
            )

        plan_id  = str(uuid.uuid4())
        idem_key = idempotency_key or f"module_send_{module_id}_{'_'.join(sorted(valid_roles))}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="module_send_1",
            action_name="module.send",
            arguments={"module_id": module_id.strip(), "target_roles": valid_roles},
            idempotency_key=idem_key,
            dry_run=dry_run,
            confirmation_id=confirmation_id,
        )

        result = await action_executor.execute(req, user_context)
        self._log_result("module.send", result, module_id)
        return result

    # ── Helpers ───────────────────────────────────────────────────────────

    def _log_result(self, action: str, result: ActionResult, identifier: str) -> None:
        logger.info(
            "[ModuleActionAgent] %s id=%s status=%s success=%s",
            action, identifier, result.status.value, result.success,
        )


# ── Singleton ─────────────────────────────────────────────────────────────────
module_action_agent = ModuleActionAgent()
