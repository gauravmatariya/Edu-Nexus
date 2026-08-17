"""
app/services/verification/repair_planner.py — Step 10: Repair Planner

Categorizes errors and deterministically selects a repair strategy.
Enforces repair budgets to prevent infinite loops.
"""

from __future__ import annotations

import logging
from typing import Dict, Any, Tuple

from app.services.verification.models import (
    ErrorCategory,
    RetryDecision,
)

logger = logging.getLogger("ai_backend.verification.repair_planner")


class RepairPlanner:
    """
    Plans repair strategies based on error categorization.
    """

    def plan_repair(
        self,
        error_msg: str,
        attempt_count: int,
        max_attempts: int,
        context: Dict[str, Any] = None,
    ) -> Tuple[RetryDecision, ErrorCategory]:
        """
        Determine the repair strategy for an error.

        Returns (RetryDecision, ErrorCategory).
        """
        logger.info("[RepairPlanner] Planning repair for error (attempt %d/%d): %s", attempt_count, max_attempts, error_msg[:100])

        if attempt_count >= max_attempts:
            logger.warning("[RepairPlanner] Max repair attempts reached (%d). Stopping.", max_attempts)
            return RetryDecision.STOP, ErrorCategory.UNKNOWN_ERROR

        category = self._categorize_error(error_msg)
        decision = self._decide_strategy(category, attempt_count)

        logger.info("[RepairPlanner] Categorized as %s → Decision: %s", category.value, decision.value)
        return decision, category

    def _categorize_error(self, error_msg: str) -> ErrorCategory:
        """Categorize raw error message into a structured taxonomy."""
        err_lower = error_msg.lower()

        if any(kw in err_lower for kw in ["timeout", "deadline", "connection refused", "socket"]):
            return ErrorCategory.TIMEOUT_ERROR

        if any(kw in err_lower for kw in ["rate limit", "429", "too many requests"]):
            return ErrorCategory.RATE_LIMIT_ERROR

        if any(kw in err_lower for kw in ["unauthorized", "401", "authentication failed"]):
            return ErrorCategory.AUTHENTICATION_ERROR

        if any(kw in err_lower for kw in ["forbidden", "403", "permission denied", "not allowed"]):
            return ErrorCategory.AUTHORIZATION_ERROR

        if any(kw in err_lower for kw in ["validation", "invalid input", "bad request", "400"]):
            return ErrorCategory.VALIDATION_ERROR

        if any(kw in err_lower for kw in ["schema error", "missing field", "expected type"]):
            return ErrorCategory.SCHEMA_ERROR

        if any(kw in err_lower for kw in ["not found", "404", "data error", "no results"]):
            return ErrorCategory.DATA_ERROR

        if any(kw in err_lower for kw in ["conflict", "409", "already exists"]):
            return ErrorCategory.CONFLICT_ERROR

        if any(kw in err_lower for kw in ["provider", "502", "503", "504", "upstream"]):
            return ErrorCategory.PROVIDER_ERROR

        if any(kw in err_lower for kw in ["business rule", "policy violation"]):
            return ErrorCategory.BUSINESS_RULE_ERROR

        if any(kw in err_lower for kw in ["verification failed", "verification error"]):
            return ErrorCategory.VERIFICATION_ERROR

        if any(kw in err_lower for kw in ["tool execution", "internal server error", "500"]):
            return ErrorCategory.TOOL_ERROR

        return ErrorCategory.UNKNOWN_ERROR

    def _decide_strategy(self, category: ErrorCategory, attempt_count: int) -> RetryDecision:
        """Map error category to deterministic retry decision."""

        if category in (ErrorCategory.TIMEOUT_ERROR, ErrorCategory.PROVIDER_ERROR, ErrorCategory.RATE_LIMIT_ERROR):
            # Transient errors — just retry with same args (backoff handled by retry executor)
            return RetryDecision.RETRY_SAME

        if category in (ErrorCategory.VALIDATION_ERROR, ErrorCategory.SCHEMA_ERROR, ErrorCategory.INPUT_ERROR, ErrorCategory.TOOL_ERROR):
            # Bad input — retry, but requires LLM to modify args
            return RetryDecision.RETRY_MODIFIED

        if category in (ErrorCategory.AUTHENTICATION_ERROR, ErrorCategory.AUTHORIZATION_ERROR):
            # Auth failures — cannot fix automatically, stop
            return RetryDecision.STOP

        if category in (ErrorCategory.BUSINESS_RULE_ERROR, ErrorCategory.DATA_ERROR):
            # Business logic / missing data — ask user for clarification
            return RetryDecision.ASK_USER

        if category == ErrorCategory.CONFLICT_ERROR:
            # Resource exists or state mismatch — replan (maybe update instead of create)
            return RetryDecision.REPLAN

        if category == ErrorCategory.VERIFICATION_ERROR:
            # Post-execution verification failed — retry modified
            return RetryDecision.RETRY_MODIFIED

        # Default for unknown
        return RetryDecision.STOP


# ── Singleton ─────────────────────────────────────────────────────────────────

repair_planner = RepairPlanner()
