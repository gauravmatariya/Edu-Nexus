"""
app/services/actions/confirmation_manager.py — Step 8: Confirmation System.

Manages time-bounded, user-scoped, plan-fingerprinted action approvals.

Security invariants:
- Only the originating user can confirm their own request.
- Confirmation is scoped to (user_id, task_id, plan_id, action_hash).
- SHA-256 hash of action arguments prevents tampering between preview and execution.
- Stale confirmations (past expires_at) are never honored.
- User B cannot confirm User A's pending action.
- If arguments change after issuance → hash mismatch → auto-invalid.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional, Tuple

from app.schemas.action_schemas import (
    ActionConfirmation,
    ConfirmationStatus,
    _compute_action_hash,
)
from app.core.config import settings

logger = logging.getLogger("ai_backend.actions.confirmation")


class ConfirmationManager:
    """
    In-memory confirmation store.

    Production note: For multi-process deployments this should be backed
    by Redis or MongoDB.  The in-memory store is correct for single-process use.
    """

    def __init__(self) -> None:
        self._store: Dict[str, ActionConfirmation] = {}

    # ── Create ─────────────────────────────────────────────────────────────

    def create(
        self,
        *,
        user_id: str,
        task_id: str,
        plan_id: str,
        action_name: str,
        arguments: Dict,
        summary: str,
        preview: Optional[Dict] = None,
        expiry_seconds: Optional[int] = None,
    ) -> ActionConfirmation:
        """
        Issue a new confirmation token.

        The action_hash is computed from (action_name, arguments, plan_id).
        Any subsequent change to these values will make the token invalid.
        """
        expiry = expiry_seconds or getattr(settings, "AGENT_CONFIRMATION_EXPIRY_SECONDS", 300)
        confirmation_id = str(uuid.uuid4())
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=expiry)

        token = ActionConfirmation(
            confirmation_id=confirmation_id,
            user_id=user_id,
            task_id=task_id,
            plan_id=plan_id,
            action_name=action_name,
            action_hash=_compute_action_hash(action_name, arguments, plan_id),
            summary=summary,
            preview=preview,
            expires_at=expires_at,
            status=ConfirmationStatus.PENDING,
        )
        self._store[confirmation_id] = token
        logger.info(
            "[Confirmation] Created %s for user=%s action=%s expires=%s",
            confirmation_id, user_id, action_name, expires_at.isoformat(),
        )
        return token

    # ── Retrieve ───────────────────────────────────────────────────────────

    def get(self, confirmation_id: str) -> Optional[ActionConfirmation]:
        """Return the confirmation token or None."""
        token = self._store.get(confirmation_id)
        if token and token.status == ConfirmationStatus.PENDING:
            # Eagerly expire if past deadline
            if datetime.now(timezone.utc) > token.expires_at:
                self._expire(confirmation_id)
                return self._store.get(confirmation_id)
        return token

    # ── Validate ───────────────────────────────────────────────────────────

    def validate(
        self,
        confirmation_id: str,
        user_id: str,
        action_name: str,
        arguments: Dict,
        plan_id: str,
    ) -> Tuple[bool, str]:
        """
        Validate that a confirmation token is usable for the given action.

        Returns (valid: bool, reason: str).

        This is called just before execution — if valid, the caller may proceed.
        """
        token = self._store.get(confirmation_id)
        if not token:
            return False, "Confirmation not found"
        return token.is_valid_for(user_id, action_name, arguments, plan_id)

    # ── Confirm ────────────────────────────────────────────────────────────

    def confirm(
        self,
        confirmation_id: str,
        user_id: str,
        action_name: str,
        arguments: Dict,
        plan_id: str,
    ) -> Tuple[bool, str, Optional[ActionConfirmation]]:
        """
        Mark a confirmation as CONFIRMED.

        Security checks performed:
        - Token exists
        - User matches
        - Not expired
        - Action/plan hash matches

        Returns (success, reason, token).
        """
        valid, reason = self.validate(confirmation_id, user_id, action_name, arguments, plan_id)
        if not valid:
            logger.warning(
                "[Confirmation] Confirm rejected: %s reason=%s user=%s",
                confirmation_id, reason, user_id,
            )
            return False, reason, None

        token = self._store[confirmation_id]
        updated = token.model_copy(
            update={
                "status": ConfirmationStatus.CONFIRMED,
                "confirmed_at": datetime.now(timezone.utc),
            }
        )
        self._store[confirmation_id] = updated
        logger.info(
            "[Confirmation] CONFIRMED: %s user=%s action=%s",
            confirmation_id, user_id, action_name,
        )
        return True, "ok", updated

    # ── Cancel ─────────────────────────────────────────────────────────────

    def cancel(self, confirmation_id: str, user_id: str) -> Tuple[bool, str]:
        """
        Cancel a pending confirmation (user-initiated).

        Returns (success, reason).
        """
        token = self._store.get(confirmation_id)
        if not token:
            return False, "Confirmation not found"
        if token.user_id != user_id:
            logger.warning(
                "[Confirmation] Cancel denied: wrong user. token_user=%s request_user=%s",
                token.user_id, user_id,
            )
            return False, "Confirmation does not belong to this user"
        if token.status != ConfirmationStatus.PENDING:
            return False, f"Cannot cancel: status is {token.status.value}"

        updated = token.model_copy(
            update={
                "status": ConfirmationStatus.CANCELLED,
                "cancelled_at": datetime.now(timezone.utc),
            }
        )
        self._store[confirmation_id] = updated
        logger.info("[Confirmation] CANCELLED: %s by user=%s", confirmation_id, user_id)
        return True, "Confirmation cancelled"

    # ── Expire stale ───────────────────────────────────────────────────────

    def expire_stale(self) -> int:
        """Mark all past-deadline PENDING confirmations as EXPIRED. Returns count."""
        now = datetime.now(timezone.utc)
        count = 0
        for cid, token in list(self._store.items()):
            if token.status == ConfirmationStatus.PENDING and now > token.expires_at:
                self._expire(cid)
                count += 1
        if count:
            logger.info("[Confirmation] Expired %d stale confirmation(s)", count)
        return count

    def _expire(self, confirmation_id: str) -> None:
        token = self._store.get(confirmation_id)
        if token:
            self._store[confirmation_id] = token.model_copy(
                update={"status": ConfirmationStatus.EXPIRED}
            )

    # ── Utility ────────────────────────────────────────────────────────────

    def pending_for_user(self, user_id: str) -> list[ActionConfirmation]:
        """Return all PENDING confirmations for a user."""
        self.expire_stale()
        return [
            t for t in self._store.values()
            if t.user_id == user_id and t.status == ConfirmationStatus.PENDING
        ]

    def invalidate_by_plan(self, plan_id: str, reason: str = "plan_changed") -> int:
        """
        Invalidate all PENDING confirmations for a plan.

        Call this when the action plan is modified after confirmation was issued.
        Prevents: approve plan v1 → execute plan v2.
        """
        count = 0
        for cid, token in list(self._store.items()):
            if token.plan_id == plan_id and token.status == ConfirmationStatus.PENDING:
                self._store[cid] = token.model_copy(
                    update={"status": ConfirmationStatus.INVALID}
                )
                count += 1
        if count:
            logger.warning(
                "[Confirmation] Invalidated %d confirmation(s) for plan=%s reason=%s",
                count, plan_id, reason,
            )
        return count


# ── Singleton ─────────────────────────────────────────────────────────────────

confirmation_manager = ConfirmationManager()
