"""
app/services/verification/numeric_verifier.py — Step 10: Numeric Verifier

Independently recomputes claimed numeric values (sums, counts, averages, percentages).
Provides a traceable formula for audit purposes.
"""

from __future__ import annotations

import logging
from typing import List, Any, Union

from app.services.verification.models import NumericVerificationTrace

logger = logging.getLogger("ai_backend.verification.numeric_verifier")


class NumericVerifier:
    """
    Performs independent Python-based recomputation of numeric values to verify
    claims made by the LLM.
    """

    def verify_count(self, claimed_count: Union[int, float, str], actual_list: List[Any]) -> NumericVerificationTrace:
        """Verify the length of a list matches the claimed count."""
        computed = len(actual_list)
        trace = NumericVerificationTrace(
            operation="count",
            claimed_value=claimed_count,
            computed_value=computed,
            inputs=[actual_list],
            formula=f"len(list_of_size_{computed}) == {computed}",
        )
        trace.check_match()
        return trace

    def verify_sum(self, claimed_sum: Union[int, float, str], values: List[Union[int, float]]) -> NumericVerificationTrace:
        """Verify the sum of a list matches the claimed sum."""
        computed = sum(values)
        trace = NumericVerificationTrace(
            operation="sum",
            claimed_value=claimed_sum,
            computed_value=computed,
            inputs=values,
            formula=f"{' + '.join(str(v) for v in values)} = {computed}",
        )
        trace.check_match()
        return trace

    def verify_percentage(
        self,
        claimed_percentage: Union[int, float, str],
        numerator: Union[int, float],
        denominator: Union[int, float],
    ) -> NumericVerificationTrace:
        """Verify a calculated percentage."""
        if denominator == 0:
            computed = 0.0
            formula = "denominator is 0 -> 0.0"
        else:
            computed = (float(numerator) / float(denominator)) * 100
            formula = f"({numerator} / {denominator}) * 100 = {computed:.2f}%"

        trace = NumericVerificationTrace(
            operation="percentage",
            claimed_value=claimed_percentage,
            computed_value=computed,
            inputs=[numerator, denominator],
            formula=formula,
        )
        trace.check_match()
        return trace


# ── Singleton ─────────────────────────────────────────────────────────────────

numeric_verifier = NumericVerifier()
