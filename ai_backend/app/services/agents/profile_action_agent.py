"""
app/services/agents/profile_action_agent.py — Step 8: ProfileActionAgent

Safe profile field updates for the current user.

WHITELIST: Only name and department are exposed to the AI.
BLOCKED:   password, passwordHash, role, permissions, tokens, sessions, instituteName.

For password changes:
  - The AI NEVER handles password values.
  - This agent returns a redirect to the official password change UI.

For role changes:
  - CRITICAL risk — blocked entirely.
  - AI redirects to the admin UI with a clear explanation.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from app.schemas.action_schemas import ActionRequest, ActionResult, ActionStatus

logger = logging.getLogger("ai_backend.agents.profile_action")

# Fields the AI is permitted to update
SAFE_PROFILE_FIELDS = frozenset(["name", "department"])


class ProfileActionAgent:
    """
    Controlled profile write agent.

    Only safe, non-sensitive fields are writable via AI.
    Sensitive operations (password, role) produce redirect responses — no AI write.
    """

    # ── profile.update_safe_fields ────────────────────────────────────────

    async def update_safe_fields(
        self,
        user_context: Dict[str, Any],
        task_id: str,
        updates: Dict[str, Any],
        idempotency_key: Optional[str] = None,
    ) -> ActionResult:
        """
        Update safe profile fields: name, department.

        LOW risk — no confirmation required.
        Any non-whitelisted field is silently filtered out.
        """
        from app.services.actions.action_executor import action_executor

        # Filter to only safe fields
        safe_updates = {
            k: str(v).strip()[:200]
            for k, v in updates.items()
            if k in SAFE_PROFILE_FIELDS and v is not None
        }

        if not safe_updates:
            return ActionResult(
                success=False, action="profile.update_safe_fields",
                status=ActionStatus.FAILED,
                message=(
                    f"No safe profile fields found in request. "
                    f"Allowed fields: {', '.join(sorted(SAFE_PROFILE_FIELDS))}. "
                    "Note: password, role, instituteName, and other sensitive fields "
                    "cannot be updated via AI."
                ),
            )

        plan_id  = str(uuid.uuid4())
        idem_key = idempotency_key or f"profile_update_{user_context.get('userId', '')}"

        req = ActionRequest(
            task_id=task_id,
            plan_id=plan_id,
            step_id="profile_update_1",
            action_name="profile.update_safe_fields",
            arguments=safe_updates,
            idempotency_key=idem_key,
            dry_run=False,
            confirmation_id=None,  # LOW risk
        )

        result = await action_executor.execute(req, user_context)
        logger.info(
            "[ProfileActionAgent] update fields=%s user=%s status=%s",
            list(safe_updates.keys()), user_context.get("userId", ""), result.status.value,
        )
        return result

    # ── password.initiate_change — REDIRECT ONLY ──────────────────────────

    async def initiate_password_change(
        self,
        user_context: Dict[str, Any],
        task_id: str,
    ) -> ActionResult:
        """
        The AI cannot change passwords.

        Returns a redirect guidance message only.
        No Node endpoint is called. No password is ever read, stored, or handled.
        """
        from app.services.actions.action_executor import action_executor

        req = ActionRequest(
            task_id=task_id,
            plan_id=str(uuid.uuid4()),
            step_id="password_redirect_1",
            action_name="password.initiate_change",
            arguments={},
        )

        # ActionExecutor handles this as a redirect-only action (node_action_endpoint=None)
        result = await action_executor.execute(req, user_context)
        logger.info(
            "[ProfileActionAgent] password change redirect for user=%s",
            user_context.get("userId", ""),
        )
        return result

    # ── role.change — CRITICAL REDIRECT ONLY ─────────────────────────────

    async def handle_role_change_request(
        self,
        user_context: Dict[str, Any],
        task_id: str,
    ) -> ActionResult:
        """
        The AI cannot change user roles.

        Returns redirect guidance to the admin UI.
        No Node write is performed.
        """
        from app.services.actions.action_executor import action_executor

        req = ActionRequest(
            task_id=task_id,
            plan_id=str(uuid.uuid4()),
            step_id="role_change_redirect_1",
            action_name="role.change",
            arguments={},
        )

        result = await action_executor.execute(req, user_context)
        logger.info(
            "[ProfileActionAgent] role change redirect for user=%s",
            user_context.get("userId", ""),
        )
        return result

    # ── Helper: detect sensitive request intent ───────────────────────────

    def is_sensitive_request(self, requested_fields: List[str]) -> Optional[str]:
        """
        Returns a warning message if the requested fields contain sensitive keys.
        Returns None if all fields are safe.
        """
        blocked = [f for f in requested_fields if f not in SAFE_PROFILE_FIELDS]
        sensitive_keywords = {
            "password", "token", "session", "role", "permission",
            "institutename", "passwordhash", "_id", "userid",
        }
        flagged = [f for f in blocked if f.lower().replace("_", "") in sensitive_keywords]
        if flagged:
            return (
                f"Sensitive field(s) detected: {', '.join(flagged)}. "
                "These fields cannot be modified via AI. "
                "Please use the official EduNexus admin interface for security-sensitive operations."
            )
        return None


# ── Singleton ─────────────────────────────────────────────────────────────────
profile_action_agent = ProfileActionAgent()
