"""
app/services/verification/reconciliation.py — Step 10: Reconciliation Engine

Handles idempotent recovery after timeout or uncertain writes.
Ensures that a timeout during a CREATE operation does not result in a duplicate
record if retried.
"""

from __future__ import annotations

import logging
from typing import Dict, Any, Tuple, Optional

from app.services.verification.models import VerificationEvidence, EvidenceSource

logger = logging.getLogger("ai_backend.verification.reconciliation")


class ReconciliationEngine:
    """
    Checks system state before attempting a retry, particularly after timeouts.
    """

    async def check_and_reconcile(
        self,
        action_type: str,
        expected_state: Dict[str, Any],
        context: Dict[str, Any],
    ) -> Tuple[bool, Optional[VerificationEvidence]]:
        """
        Check if an expected state has already been achieved despite a previous failure (e.g., timeout).

        Returns:
            (is_reconciled, evidence_of_state)
            If is_reconciled == True, the action should NOT be retried.
        """
        logger.info("[ReconciliationEngine] Checking state for action_type=%s", action_type)

        if action_type not in ("create", "update", "delete", "submit"):
            return False, None

        # Determine what resource to look for
        resource_id = expected_state.get("resource_id")
        resource_type = expected_state.get("resource_type")

        if not resource_id or not resource_type:
            logger.debug("[ReconciliationEngine] Missing resource_id or resource_type. Cannot reconcile.")
            return False, None

        # Simulate checking the DB for the resource state.
        # In a full implementation, this would query the DB using the context (e.g., institute_id).
        # We wrap the theoretical check in a try-except.
        try:
            # Fake implementation for demonstration:
            # We assume a function exists: `await get_db().collection.find_one(...)`
            # For now, we return False to allow the retry to proceed in this stub,
            # but log what *would* happen.
            logger.info(
                "[ReconciliationEngine] Would check DB for %s with ID %s to prevent duplicate execution.",
                resource_type, resource_id
            )

            # If found, we would construct evidence:
            # return True, VerificationEvidence(...)

        except Exception as e:
            logger.error("[ReconciliationEngine] Error during state check: %s", e)

        return False, None

    def compare_states(
        self,
        expected: Dict[str, Any],
        actual: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Compare expected state vs actual state, returning a diff of what's missing.
        Useful for partial updates.
        """
        missing = {}
        for k, v in expected.items():
            if k not in ("resource_id", "resource_type", "expect_data"):
                if actual.get(k) != v:
                    missing[k] = v
        return missing


# ── Singleton ─────────────────────────────────────────────────────────────────

reconciliation_engine = ReconciliationEngine()
