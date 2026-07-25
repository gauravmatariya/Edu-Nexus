"""
Confidence Scoring Utilities
==============================
Shared confidence calculation logic used by all pipeline phases.
"""

from typing import List, Dict, Any
from app.core.config import settings


def should_escalate_to_ml(confidence: float) -> bool:
    """Check if a field's confidence is below PARSER_CONFIDENCE threshold."""
    return confidence < settings.PARSER_CONFIDENCE


def should_escalate_to_llm(confidence: float) -> bool:
    """Check if a field's confidence is below MATCH_CONFIDENCE threshold after ML."""
    return confidence < settings.MATCH_CONFIDENCE


def is_uncertain(confidence: float) -> bool:
    """Check if a field is flagged as uncertain even after LLM."""
    return confidence < settings.LLM_THRESHOLD


def aggregate_confidence(confidences: List[float]) -> float:
    """Calculate weighted average confidence from a list of scores."""
    if not confidences:
        return 0.0
    return sum(confidences) / len(confidences)


def form_confidence(fields: List[Dict[str, Any]]) -> float:
    """Calculate overall confidence for a form based on its fields."""
    if not fields:
        return 0.0
    confs = [f.get("confidence", 0.5) for f in fields]
    return aggregate_confidence(confs)


def classify_confidence(confidence: float) -> str:
    """Classify confidence into a human-readable level."""
    if confidence >= 0.9:
        return "high"
    elif confidence >= 0.7:
        return "medium"
    elif confidence >= 0.4:
        return "low"
    return "uncertain"
