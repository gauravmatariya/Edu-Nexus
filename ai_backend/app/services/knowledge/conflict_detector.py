"""
app/services/knowledge/conflict_detector.py — Step 5: Knowledge vs Live Data Conflict Detection

If retrieved knowledge claims something that contradicts live tool data,
this module detects the conflict, emits an internal log event, and
ensures the response prefers live data for current operational state.

Rule: LIVE DATA ALWAYS WINS for current state.
      KNOWLEDGE is for context/explanation, not authoritative current values.

Example conflict:
  Knowledge:  "Research module normally has 20 fields."
  Live tool:  current form has 24 fields.
  Resolution: "The current form has 24 fields." (live wins)
  Internal event: KNOWLEDGE_CONFLICT_DETECTED (logged, not exposed to user)
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.services.knowledge.knowledge_document import KnowledgeConflictEvent

logger = logging.getLogger("ai_backend.knowledge.conflict")


# ── Conflict signal patterns ──────────────────────────────────────────────────
# Each pattern is: (field_label, knowledge_key_words, live_key)
# When the live tool result contains `live_key` and the knowledge text
# contains a conflicting claim, a conflict is flagged.

_CONFLICT_PATTERNS: List[Tuple[str, List[str], str]] = [
    # field count conflicts
    ("field_count",   ["fields", "field count", "number of fields"], "total_fields"),
    # submission status conflicts
    ("status_claim",  ["submitted", "incomplete", "pending"], "submission_status"),
    # module active/inactive
    ("module_status", ["active module", "inactive module", "archived"], "lifecycle_status"),
    # academic year
    ("academic_year", ["academic year", "current year"], "academic_year"),
]


def detect_conflict(
    *,
    knowledge_chunks: List[Dict[str, Any]],
    live_tool_results: Dict[str, Any],
    agent_context: Dict[str, Any],
    request_id: Optional[str] = None,
) -> Tuple[bool, List[KnowledgeConflictEvent]]:
    """
    Compare knowledge chunks against live tool results.

    Returns:
        (has_conflict: bool, events: list[KnowledgeConflictEvent])

    Events are logged internally. The caller should use live data for
    current operational queries and treat knowledge as context only.
    """
    events: List[KnowledgeConflictEvent] = []
    user = agent_context.get("user", {})
    institute_id = user.get("instituteId", "")

    for chunk in knowledge_chunks:
        chunk_text = (chunk.get("text_preview") or "").lower()
        chunk_id   = chunk.get("chunk_id", "")
        knowledge_id = chunk.get("knowledge_id", chunk_id)

        for field_label, knowledge_keywords, live_key in _CONFLICT_PATTERNS:
            # Check if this chunk discusses the topic
            if not any(kw in chunk_text for kw in knowledge_keywords):
                continue

            # Check if live tool result has this field
            live_value = _extract_live_value(live_tool_results, live_key)
            if live_value is None:
                continue

            # Look for specific numeric/status claims in chunk text
            knowledge_claim = _extract_claim(chunk_text, knowledge_keywords)
            if not knowledge_claim:
                continue

            # Conflict: if the claims are clearly different
            if _claims_differ(knowledge_claim, str(live_value)):
                event = KnowledgeConflictEvent(
                    request_id      = request_id,
                    knowledge_id    = knowledge_id,
                    chunk_id        = chunk_id,
                    live_tool       = live_key,
                    conflict_field  = field_label,
                    knowledge_value = knowledge_claim[:200],
                    live_value      = str(live_value)[:200],
                    resolution      = "LIVE_DATA_WINS",
                    institute_id    = institute_id,
                )
                events.append(event)
                logger.warning(
                    "[ConflictDetector] KNOWLEDGE_CONFLICT_DETECTED | "
                    "field=%s | knowledge='%s' | live='%s' | chunk=%s",
                    field_label, knowledge_claim[:50], str(live_value)[:50], chunk_id[:8]
                )

    return bool(events), events


def _extract_live_value(live_results: Dict[str, Any], key: str) -> Optional[Any]:
    """Recursively search for a key in nested live results dict."""
    if key in live_results:
        return live_results[key]
    for v in live_results.values():
        if isinstance(v, dict):
            found = _extract_live_value(v, key)
            if found is not None:
                return found
    return None


def _extract_claim(text: str, keywords: List[str]) -> str:
    """Extract a short claim string around the first keyword occurrence."""
    import re
    for kw in keywords:
        idx = text.find(kw)
        if idx >= 0:
            start = max(0, idx - 30)
            end   = min(len(text), idx + 80)
            return text[start:end].strip()
    return ""


def _claims_differ(claim_a: str, claim_b: str) -> bool:
    """
    Heuristic: extract numbers from both claims and compare.
    If numbers exist and differ, flag as conflict.
    """
    import re
    nums_a = re.findall(r"\d+", claim_a)
    nums_b = re.findall(r"\d+", claim_b)
    if nums_a and nums_b:
        return nums_a[0] != nums_b[0]
    # For status strings, compare directly
    return claim_a.lower() != claim_b.lower() and len(claim_a) > 3 and len(claim_b) > 3


async def log_conflict_events(events: List[KnowledgeConflictEvent]) -> None:
    """Persist conflict events to MongoDB for audit/analysis. Non-blocking."""
    if not events:
        return
    try:
        from app.db.connection import get_db
        db = get_db()
        docs = [e.model_dump() for e in events]
        await db.knowledge_conflicts.insert_many(docs)
    except Exception as e:
        logger.warning("[ConflictDetector] Failed to persist conflict events: %s", e)
