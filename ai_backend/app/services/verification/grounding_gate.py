"""
app/services/verification/grounding_gate.py — Step 10: Response Grounding Gate

The final safeguard before ANY response is sent to the user.

Responsibilities:
1. Extract claims from the proposed response text.
2. Check claims against the evidence pool.
3. Remove or downgrade unsupported claims.
4. Ensure critical verification failures are not masked.
5. Deterministically compute final task status.

RULE: The gate cannot be bypassed by model output.
If a critical claim has no evidence, the response MUST be altered.
"""

from __future__ import annotations

import logging
from typing import Dict, List, Any

from app.services.verification.models import (
    GroundingGateResult,
    VerificationResult,
    VerificationStatus,
    TaskFinalStatus,
    VerificationEvidence,
    ClaimLevel,
    ClaimRecord,
)
from app.services.verification.claim_extractor import claim_extractor

logger = logging.getLogger("ai_backend.verification.grounding_gate")


class ResponseGroundingGate:
    """
    Final security gate for all agent responses.
    Prevents hallucinated facts and unsupported claims from reaching the user.
    """

    def apply(
        self,
        task_id: str,
        proposed_response: str,
        evidence_pool: List[VerificationEvidence],
        verification_results: List[VerificationResult],
    ) -> GroundingGateResult:
        """
        Apply grounding rules to the proposed response.

        Returns a GroundingGateResult which contains the (potentially modified)
        response and the deterministic final task status.
        """
        logger.info(
            "[GroundingGate] Checking response for task_id=%s (evidence=%d, verifications=%d)",
            task_id, len(evidence_pool), len(verification_results)
        )

        # 1. Build claim evidence map
        claim_map = claim_extractor.build(task_id, proposed_response, evidence_pool)

        # 2. Check for critical verification failures
        critical_failures = [
            vr for vr in verification_results
            if vr.status == VerificationStatus.FAILED_VERIFICATION
        ]
        has_critical_failure = len(critical_failures) > 0

        # 3. Process claims and modify response if necessary
        grounded_response = proposed_response
        removed_claims = []
        downgraded_claims = []
        warnings_added = []

        # If there's a critical verification failure, the system MUST state that.
        if has_critical_failure:
            logger.warning("[GroundingGate] Critical verification failure detected. Modifying response.")
            warning_msg = (
                "\n\n⚠ **SYSTEM WARNING**: The requested operation encountered critical verification failures. "
                "The system cannot confirm the action was successful."
            )
            if warning_msg not in grounded_response:
                grounded_response += warning_msg
                warnings_added.append("Injected critical verification failure warning")

        # Process each claim
        # Sort by length descending so we replace longer phrases first
        sorted_claims = sorted(claim_map.claims, key=lambda c: len(c.claim), reverse=True)

        for claim in sorted_claims:
            # Rule A: Critical claim with no evidence → Remove/Replace
            if claim.is_critical and claim.level in (ClaimLevel.UNKNOWN, ClaimLevel.INFERRED):
                logger.info(
                    "[GroundingGate] Removing unsupported critical claim: '%s' (level=%s)",
                    claim.claim, claim.level.value
                )
                replacement = "[Unable to verify system state for this claim]"
                grounded_response = grounded_response.replace(claim.claim, replacement)
                removed_claims.append(claim.claim)

            # Rule B: Downgrade unsupported non-critical claims
            elif claim.level != ClaimLevel.DIRECTLY_VERIFIED:
                safe_phrase = claim.safe_response_phrase(claim.claim)
                if safe_phrase != claim.claim:
                    logger.info(
                        "[GroundingGate] Downgrading claim language: '%s' → '%s'",
                        claim.claim, safe_phrase
                    )
                    grounded_response = grounded_response.replace(claim.claim, safe_phrase)
                    downgraded_claims.append(claim.claim)

        # 4. Add verification warnings if missing
        for vr in verification_results:
            for warning in vr.warnings:
                # Add if not already in response (simple substring check)
                if warning not in grounded_response:
                    grounded_response += f"\n⚠ {warning}"
                    warnings_added.append(warning)

        # 5. Compute Final Task Status (Deterministic)
        # Note: True final status comes from checkpoints, but the gate provides an estimate
        # based on verification results if checkpoints are not passed.
        final_status = self._estimate_final_status(verification_results)

        # 6. Build Result
        passed = len(removed_claims) == 0 and not has_critical_failure

        logger.info(
            "[GroundingGate] Gate applied: passed=%s, status=%s, removed=%d, downgraded=%d",
            passed, final_status.value, len(removed_claims), len(downgraded_claims)
        )

        return GroundingGateResult(
            task_id=task_id,
            passed=passed,
            final_task_status=final_status,
            original_response=proposed_response,
            grounded_response=grounded_response.strip(),
            claim_map=claim_map,
            removed_claims=removed_claims,
            downgraded_claims=downgraded_claims,
            warnings_added=warnings_added,
            overall_confidence=claim_map.overall_confidence(),
        )

    def _estimate_final_status(self, verification_results: List[VerificationResult]) -> TaskFinalStatus:
        """Estimate final status from verification results."""
        if not verification_results:
            return TaskFinalStatus.COMPLETED  # Default to completed if no verifications needed

        statuses = [vr.status for vr in verification_results]

        if any(s == VerificationStatus.FAILED_VERIFICATION for s in statuses):
            return TaskFinalStatus.FAILED

        if any(s == VerificationStatus.PARTIALLY_VERIFIED for s in statuses):
            return TaskFinalStatus.PARTIALLY_COMPLETED

        if any(s == VerificationStatus.VERIFIED_WITH_WARNINGS for s in statuses):
            return TaskFinalStatus.COMPLETED_WITH_WARNINGS

        if all(s in (VerificationStatus.VERIFIED, VerificationStatus.NOT_VERIFIABLE) for s in statuses):
            return TaskFinalStatus.COMPLETED

        return TaskFinalStatus.FAILED


# ── Singleton ─────────────────────────────────────────────────────────────────

response_grounding_gate = ResponseGroundingGate()
