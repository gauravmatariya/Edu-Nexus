"""
app/services/actions/risk_policy.py — Step 8: Risk & Action Policy.

Deterministic risk enforcement.  The LLM cannot override these values.

Responsibilities:
- confirmation_required(risk_level): should the action wait for user approval?
- can_auto_retry(action_name): is automatic retry safe for this action?
- validate_bulk_count(action_name, count): block oversized bulk operations.
- check_rate_limit(user_id, task_id): prevent rapid automated writes.
- normalize_arguments(action_name, arguments): sanitize LLM-generated args.
"""

from __future__ import annotations

import logging
import time
from collections import defaultdict
from typing import Any, Dict, Optional, Tuple

from app.schemas.action_schemas import RiskLevel
from app.core.config import settings

logger = logging.getLogger("ai_backend.actions.risk_policy")

# ── Policy Defaults (overridden by settings) ──────────────────────────────────

_CONFIRM_THRESHOLD_DEFAULT = "MEDIUM"   # Confirm anything at or above this risk
_MAX_BULK_DEFAULT          = 100
_EXPIRY_DEFAULT            = 300        # seconds
_RATE_LIMIT_PER_MIN        = 10         # per-user per-minute
_RATE_LIMIT_PER_TASK       = 50         # per-task lifetime

# ── Actions that are safe to auto-retry (idempotent, infrastructure-only) ──────
_SAFE_RETRY_ACTIONS = frozenset([
    "submission.save_progress",
    "module.create",      # Node handles idempotency via idempotency_key
    "module.update",      # Idempotent on same payload
    "module.send",        # Node skips existing assignments
    "profile.update_safe_fields",
])

# ── Actions that MUST NOT be auto-retried ─────────────────────────────────────
_NO_RETRY_ACTIONS = frozenset([
    "notification.announce",  # Not idempotent — creates duplicate notifications
    "submission.submit",      # Node blocks re-submission, but we still shouldn't retry
    "password.initiate_change",
    "role.change",
])

# ── Risk level ordering ───────────────────────────────────────────────────────
_RISK_ORDER: Dict[RiskLevel, int] = {
    RiskLevel.LOW:      0,
    RiskLevel.MEDIUM:   1,
    RiskLevel.HIGH:     2,
    RiskLevel.CRITICAL: 3,
}

# ── Per-action bulk limits (overridden by action definition max_bulk_records) ──
_BULK_LIMITS: Dict[str, int] = {
    "module.send":              500,
    "notification.announce":    1000,
}


class RiskPolicy:
    """
    Deterministic action policy engine.

    All decisions are made from config + tool definitions.
    The LLM cannot adjust risk levels or bypass limits.
    """

    def __init__(self) -> None:
        # Rate-limit buckets: { user_id: [(timestamp, action_name), ...] }
        self._rate_buckets: Dict[str, list] = defaultdict(list)
        # Per-task action count: { task_id: int }
        self._task_counts:  Dict[str, int]  = defaultdict(int)

    # ── Confirmation policy ───────────────────────────────────────────────

    def confirmation_required(self, risk_level: RiskLevel) -> bool:
        """
        Returns True if this risk level requires user confirmation.

        Threshold is configured via AGENT_ACTION_CONFIRM_THRESHOLD.
        Default: MEDIUM and above require confirmation.
        The LLM cannot lower this threshold.
        """
        threshold_str = getattr(settings, "AGENT_ACTION_CONFIRM_THRESHOLD", _CONFIRM_THRESHOLD_DEFAULT)
        try:
            threshold = RiskLevel(threshold_str.upper())
        except ValueError:
            threshold = RiskLevel.MEDIUM

        return _RISK_ORDER[risk_level] >= _RISK_ORDER[threshold]

    # ── Retry policy ──────────────────────────────────────────────────────

    def can_auto_retry(self, action_name: str) -> bool:
        """
        Returns True only if the action is explicitly listed as safe to retry.

        Do NOT retry: notifications, submissions, password, role changes.
        """
        if action_name in _NO_RETRY_ACTIONS:
            return False
        return action_name in _SAFE_RETRY_ACTIONS

    # ── Bulk limits ────────────────────────────────────────────────────────

    def max_bulk_records(self, action_name: str, tool_max: Optional[int] = None) -> int:
        """Return the effective bulk limit for an action."""
        global_max = getattr(settings, "AGENT_MAX_BULK_RECORDS", _MAX_BULK_DEFAULT)
        action_max = _BULK_LIMITS.get(action_name, global_max)
        # Take the most restrictive limit
        limits = [global_max, action_max]
        if tool_max is not None:
            limits.append(tool_max)
        return min(limits)

    def validate_bulk_count(
        self, action_name: str, count: int, tool_max: Optional[int] = None
    ) -> Tuple[bool, str]:
        """
        Validate that a bulk count is within policy limits.

        Returns (allowed: bool, reason: str).
        """
        limit = self.max_bulk_records(action_name, tool_max)
        if count > limit:
            reason = (
                f"Bulk operation blocked: {count} records exceeds the configured "
                f"limit of {limit} for '{action_name}'. "
                f"Split into smaller batches or have an admin increase the limit."
            )
            logger.warning("[RiskPolicy] %s", reason)
            return False, reason
        return True, "ok"

    # ── Rate limiting ──────────────────────────────────────────────────────

    def check_rate_limit(
        self, user_id: str, task_id: str, action_name: str
    ) -> Tuple[bool, str]:
        """
        Enforce per-user per-minute and per-task lifetime action limits.

        Returns (allowed: bool, reason: str).
        """
        now = time.monotonic()
        per_min = getattr(settings, "AGENT_ACTION_RATE_LIMIT_PER_MIN", _RATE_LIMIT_PER_MIN)
        per_task = getattr(settings, "AGENT_ACTION_RATE_LIMIT_PER_TASK", _RATE_LIMIT_PER_TASK)

        # ── Per-minute sliding window ──
        bucket = self._rate_buckets[user_id]
        # Remove entries older than 60 seconds
        self._rate_buckets[user_id] = [(ts, a) for ts, a in bucket if now - ts < 60]
        if len(self._rate_buckets[user_id]) >= per_min:
            reason = (
                f"Action rate limit reached: max {per_min} actions per minute per user. "
                "Please wait before performing more actions."
            )
            logger.warning("[RiskPolicy] Rate limit hit: user=%s action=%s", user_id, action_name)
            return False, reason
        self._rate_buckets[user_id].append((now, action_name))

        # ── Per-task lifetime count ──
        self._task_counts[task_id] += 1
        if self._task_counts[task_id] > per_task:
            reason = (
                f"Task action limit reached: max {per_task} actions per task. "
                "Start a new task to continue."
            )
            logger.warning("[RiskPolicy] Task limit hit: task=%s action=%s", task_id, action_name)
            return False, reason

        return True, "ok"

    # ── Argument normalisation ─────────────────────────────────────────────

    def normalize_arguments(
        self, action_name: str, arguments: Dict[str, Any]
    ) -> Tuple[Dict[str, Any], list]:
        """
        Sanitize and normalize LLM-generated action arguments.

        Returns (normalized_args, warnings).

        Rules:
        - Strings are stripped and truncated to safe lengths.
        - Unknown/extra keys are logged as warnings but allowed through.
        - No "clever" fixing of dangerous fields (role, userId, etc.).
        - Rejected dangerous keys are removed and warning returned.
        """
        warnings = []
        normalized: Dict[str, Any] = {}

        # Fields the LLM is never permitted to set directly
        _blocked_fields = {
            "userId", "user_id", "_id", "instituteName",  # identity — comes from trusted context
            "password", "passwordHash", "token",           # secrets
            "role", "permissions",                          # authorization
            "inRecycleBin", "isDefault",                   # lifecycle flags
            "createdBy", "assignedBy",                     # server-set provenance
        }

        for key, value in arguments.items():
            if key in _blocked_fields:
                warnings.append(
                    f"Field '{key}' was rejected: this field is controlled by the server "
                    "and cannot be set by AI-generated arguments."
                )
                logger.warning(
                    "[RiskPolicy] Blocked field in args: key=%s action=%s", key, action_name
                )
                continue

            # Normalize string values
            if isinstance(value, str):
                value = value.strip()
                # Truncate oversized strings
                if len(value) > 2000:
                    value = value[:2000]
                    warnings.append(f"Field '{key}' was truncated to 2000 characters.")

            normalized[key] = value

        return normalized, warnings

    # ── Confirmation expiry ────────────────────────────────────────────────

    def confirmation_expiry_seconds(self) -> int:
        return getattr(settings, "AGENT_CONFIRMATION_EXPIRY_SECONDS", _EXPIRY_DEFAULT)


# ── Singleton ─────────────────────────────────────────────────────────────────

risk_policy = RiskPolicy()
