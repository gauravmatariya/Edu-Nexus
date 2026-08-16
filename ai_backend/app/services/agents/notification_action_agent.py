"""
app/services/agents/notification_action_agent.py — Step 8: NotificationActionAgent

Controlled notification (announcement) write operations.

Capabilities:
  - notification.announce → POST /internal/ai/action/notification/announce

Security:
- Recipients are resolved from the database by Node — never from LLM-generated lists.
- Not idempotent: each call creates new notification records. Always requires confirmation.
- Dry-run: shows recipient count and message preview without writing.
- Role scope: Enforced by Node from trusted user_context. The AI cannot expand scope.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from app.schemas.action_schemas import ActionRequest, ActionResult, ActionStatus

logger = logging.getLogger("ai_backend.agents.notification_action")


class NotificationActionAgent:
    """
    Controlled notification write agent.

    HIGH risk — always requires confirmation.
    Not idempotent — each call creates new DB records.
    Recipients resolved from DB by Node — never from LLM-supplied lists.
    """

    # ── notification.announce ─────────────────────────────────────────────

    async def announce(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        message: str,
        title: str = "Announcement",
        target_roles: Optional[List[str]] = None,
        dry_run: bool = False,
        confirmation_id: Optional[str] = None,
    ) -> ActionResult:
        """
        Send an announcement to institute users.

        Always dry_run first (returns recipient count and preview).
        Confirmation is required before real execution.

        HIGH risk:
        - Sends to many users simultaneously
        - Not idempotent (no deduplication)
        - Cannot be "unsent"
        """
        from app.services.actions.action_executor import action_executor

        message = (message or "").strip()
        if not message:
            return ActionResult(
                success=False, action="notification.announce",
                status=ActionStatus.FAILED,
                message="Announcement message cannot be empty.",
            )
        if len(message) > 1000:
            return ActionResult(
                success=False, action="notification.announce",
                status=ActionStatus.FAILED,
                message="Announcement message is too long (max 1000 characters).",
            )

        valid_roles = [r for r in (target_roles or ["faculty", "student"])
                       if r in ("faculty", "student", "admin", "institute_admin")]
        if not valid_roles:
            valid_roles = ["faculty", "student"]

        plan_id = str(uuid.uuid4())

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="announce_1",
            action_name="notification.announce",
            arguments={
                "title":        title.strip()[:200] if title else "Announcement",
                "message":      message,
                "target_roles": valid_roles,
            },
            dry_run=dry_run,
            confirmation_id=confirmation_id,
        )

        result = await action_executor.execute(req, user_context)
        logger.info(
            "[NotificationActionAgent] announce status=%s roles=%s",
            result.status.value, valid_roles,
        )
        return result

    # ── Dry-run convenience ───────────────────────────────────────────────

    async def preview_announcement(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        message: str,
        title: str = "Announcement",
        target_roles: Optional[List[str]] = None,
    ) -> ActionResult:
        """
        Run a dry-run preview: shows recipient count, roles, and message snippet.
        No DB write occurs.
        """
        return await self.announce(
            user_context=user_context,
            task_id=task_id,
            message=message,
            title=title,
            target_roles=target_roles,
            dry_run=True,
            confirmation_id=None,
        )


# ── Singleton ─────────────────────────────────────────────────────────────────
notification_action_agent = NotificationActionAgent()
