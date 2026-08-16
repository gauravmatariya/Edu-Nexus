import logging
from typing import Any, Tuple

from app.schemas.autofill_schemas import AutofillDecision, FieldStatus
from app.schemas.form_schema import FormFieldSchema
from app.core.config import settings

logger = logging.getLogger("ai_backend.autofill.decision_engine")

class AutofillDecisionEngine:
    """
    Decides whether a field should be filled automatically, left blank,
    flagged for review, or marked invalid, based on confidence and rules.
    """

    @classmethod
    def decide(
        cls, 
        field: FormFieldSchema, 
        value: Any, 
        confidence: float, 
        method: str
    ) -> Tuple[AutofillDecision, FieldStatus, str]:
        """
        Returns: (AutofillDecision, FieldStatus, reasoning_string)
        """
        min_confidence = getattr(settings, "AUTOFILL_MIN_CONFIDENCE", 65) / 100.0
        review_threshold = 0.85  # Below this, but above min_confidence -> NEEDS_REVIEW

        if value is None or str(value).strip() == "":
            if field.default is not None:
                return AutofillDecision.USE_DEFAULT, FieldStatus.AVAILABLE, "Value missing, using default"
            
            if field.required:
                return AutofillDecision.LEAVE_BLANK, FieldStatus.MISSING, "Required field missing from data"
            else:
                return AutofillDecision.LEAVE_BLANK, FieldStatus.NOT_APPLICABLE, "Optional field missing from data"

        # We have a value
        if confidence < min_confidence:
            return AutofillDecision.LEAVE_BLANK, FieldStatus.AMBIGUOUS, f"Confidence {confidence:.2f} too low (min {min_confidence})"
            
        if confidence < review_threshold:
            return AutofillDecision.NEEDS_REVIEW, FieldStatus.AVAILABLE, f"Confidence {confidence:.2f} requires human review"

        # Field validation
        if not cls._passes_basic_validation(field, value):
            return AutofillDecision.INVALID, FieldStatus.INVALID, f"Value '{value}' failed schema validation for type {field.type.value}"

        return AutofillDecision.FILL, FieldStatus.AVAILABLE, f"High confidence match ({confidence:.2f})"


    @classmethod
    def _passes_basic_validation(cls, field: FormFieldSchema, value: Any) -> bool:
        """Basic type checking before injection."""
        # Simple validation
        if field.type.value == "NUMBER":
            try:
                float(value)
                return True
            except (ValueError, TypeError):
                return False
                
        if field.type.value in ("SELECT", "MULTI_SELECT"):
            if field.options:
                if isinstance(value, list):
                    return all(v in field.options for v in value)
                return value in field.options
            
        # In a real engine, we'd add regex validation for EMAIL, PHONE, URL, etc.
        return True
