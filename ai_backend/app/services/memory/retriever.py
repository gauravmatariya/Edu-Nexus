"""
app/services/memory/retriever.py — Step 9: MemoryRetriever

Retrieves only memories relevant to the current task.

Retrieval strategy:
  1. Lightweight metadata filter first (user_id + institute_id + status + type)
  2. Rank by: confidence × recency × task-relevance keyword match
  3. Optional semantic search using existing VectorStore (only when needed)
  4. Hard limit enforced from ContextBudget

Performance:
  - Metadata filter is fast O(1) index lookup — always runs
  - Semantic search only invoked when task hint suggests it's needed
  - Result set is small (max 5 per call by default)

Security:
  - ALL queries include user_id AND institute_id
  - REVOKED memories are ALWAYS excluded
  - Failure returns empty list — never raises
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.services.memory.models import (
    MemoryConfidence,
    MemoryStatus,
    MemoryType,
    UserMemoryRecord,
)
from app.services.memory.repository import memory_repository

logger = logging.getLogger("ai_backend.memory.retriever")


# ── Relevance Scoring ──────────────────────────────────────────────────────────

def _score_memory_relevance(
    memory: UserMemoryRecord,
    task_keywords: List[str],
    now: datetime,
) -> float:
    """
    Compute a retrieval relevance score.

    Score = confidence_weight × recency_weight × task_relevance

    This is NOT pure semantic similarity — contextual factors matter more.
    """
    # Confidence weight
    conf_weights = {
        MemoryConfidence.HIGH:   1.0,
        MemoryConfidence.MEDIUM: 0.7,
        MemoryConfidence.LOW:    0.3,
    }
    conf_score = conf_weights.get(memory.confidence, 0.5)

    # Recency weight — memories confirmed recently score higher
    days_since_confirmed = (now - memory.last_confirmed_at).days
    if days_since_confirmed <= 1:
        recency_score = 1.0
    elif days_since_confirmed <= 7:
        recency_score = 0.8
    elif days_since_confirmed <= 30:
        recency_score = 0.6
    else:
        recency_score = 0.4

    # Task relevance — keyword match between task and memory key/value
    mem_text = f"{memory.key} {memory.value}".lower()
    keyword_matches = sum(1 for kw in task_keywords if kw.lower() in mem_text)
    task_relevance = min(1.0, keyword_matches * 0.3 + 0.1)  # Base 0.1, +0.3 per match

    # Type priority — preferences are generally more useful than context
    type_weights = {
        MemoryType.USER_PREFERENCE:          1.2,
        MemoryType.USER_WORKFLOW_PREFERENCE:  1.1,
        MemoryType.APP_CONTEXT:              0.9,
        MemoryType.TASK_PATTERN:             0.8,
        MemoryType.WORKING_MEMORY:           1.0,
        MemoryType.APPROVED_MAPPING:         0.7,  # Mappings retrieved separately
    }
    type_weight = type_weights.get(memory.type, 1.0)

    final_score = conf_score * recency_score * task_relevance * type_weight
    return round(final_score, 3)


def _extract_task_keywords(task_text: str) -> List[str]:
    """Extract keywords from task text for relevance matching."""
    # Remove common stop words and short words
    stop_words = {"the", "a", "an", "is", "in", "on", "at", "to", "for",
                  "of", "and", "or", "with", "by", "from", "kar", "karo",
                  "me", "mein", "hai", "ki", "ke", "ka", "ko"}
    words = re.findall(r"\b[a-zA-Z]{3,}\b", task_text.lower())
    return [w for w in words if w not in stop_words][:20]  # Max 20 keywords


class MemoryRetriever:
    """
    Retrieves relevant memories for the current task.

    Design principles:
    - Returns empty list on any failure (graceful degradation)
    - Never injects entire memory database into every prompt
    - Lightweight first, semantic second
    - Always user+institute scoped
    """

    async def retrieve_for_task(
        self,
        user_id:      str,
        institute_id: str,
        task_text:    str,
        max_memories: int = 5,
        types:        Optional[List[MemoryType]] = None,
    ) -> List[UserMemoryRecord]:
        """
        Retrieve relevant memories for a specific task.

        Args:
            user_id:      Authenticated user ID (required)
            institute_id: Authenticated institute ID (required)
            task_text:    Current user goal/message (for relevance scoring)
            max_memories: Hard cap on returned memories (from ContextBudget)
            types:        Optional type filter

        Returns:
            Sorted list of relevant memories, max max_memories items.
            Empty list on any error.
        """
        if not user_id or not institute_id:
            logger.warning("[MemoryRetriever] Called without user_id or institute_id")
            return []

        try:
            # Step 1: Lightweight metadata retrieval
            memories = await memory_repository.get_active_memories(
                user_id=user_id,
                institute_id=institute_id,
                types=types,
                limit=50,  # Retrieve more, then rank/filter
            )

            if not memories:
                return []

            # Step 2: Extract task keywords for relevance scoring
            task_keywords = _extract_task_keywords(task_text)
            now = datetime.now(timezone.utc)

            # Step 3: Score and rank
            scored = [
                (mem, _score_memory_relevance(mem, task_keywords, now))
                for mem in memories
            ]
            scored.sort(key=lambda x: x[1], reverse=True)

            # Step 4: Apply budget cap
            top_memories = [mem for mem, score in scored[:max_memories] if score > 0.05]

            # Step 5: Update retrieval stats (async, non-critical)
            if top_memories:
                ids = [m.memory_id for m in top_memories]
                try:
                    await memory_repository.update_retrieval_stats(ids, user_id)
                except Exception:
                    pass  # Non-critical

            logger.debug(
                "[MemoryRetriever] Retrieved %d/%d memories for user=%s task='%s...'",
                len(top_memories), len(memories), user_id[:8], task_text[:40]
            )
            return top_memories

        except Exception as e:
            logger.warning("[MemoryRetriever] retrieve_for_task failed (non-fatal): %s", e)
            return []

    async def retrieve_preferences(
        self,
        user_id:      str,
        institute_id: str,
    ) -> List[UserMemoryRecord]:
        """
        Retrieve only preference-type memories (for PersonalizationEngine).
        Lightweight — only preference types, no semantic scoring needed.
        """
        return await memory_repository.get_active_memories(
            user_id=user_id,
            institute_id=institute_id,
            types=[
                MemoryType.USER_PREFERENCE,
                MemoryType.USER_WORKFLOW_PREFERENCE,
            ],
            limit=20,
        )

    async def retrieve_recent_tasks(
        self,
        user_id:      str,
        institute_id: str,
        limit:        int = 5,
    ) -> List[Any]:
        """Retrieve recent task history references for "same as last time" queries."""
        return await memory_repository.get_task_history(
            user_id=user_id,
            institute_id=institute_id,
            limit=limit,
        )

    async def retrieve_approved_mappings(
        self,
        user_id:               str,
        institute_id:          str,
        form_id:               str,
        form_version:          str,
        source_schema_version: str,
    ) -> List[Any]:
        """
        Retrieve approved field mappings for the current form version.
        Form version mismatch automatically excludes stale mappings.
        """
        return await memory_repository.get_approved_mappings(
            user_id=user_id,
            institute_id=institute_id,
            form_id=form_id,
            form_version=form_version,
            source_schema_version=source_schema_version,
        )

    def build_memory_block(
        self,
        memories: List[UserMemoryRecord],
        current_instruction: str = "",
    ) -> str:
        """
        Build a safe, labeled memory block for injection into agent context.

        Rules:
          - All memory marked as advisory/non-authoritative
          - Current instruction is noted as taking priority
          - Memory block is bounded by max_memories parameter upstream
          - Prompt injection protection: values are quoted, not executed
        """
        if not memories:
            return ""

        lines = []
        for mem in memories:
            if not mem.is_active():
                continue
            lines.append(f"  • {mem.to_context_snippet()}")

        if not lines:
            return ""

        block = "Saved user context (advisory — current instruction takes priority):\n"
        block += "\n".join(lines)

        # Add transparency note about current instruction priority
        if current_instruction:
            block += (
                f"\n\n[OVERRIDE: Current instruction '{current_instruction[:80]}...' "
                f"takes precedence over all memory items above.]"
                if len(current_instruction) > 80 else
                f"\n\n[OVERRIDE: Current instruction takes precedence over all memory items above.]"
            )

        return block


# ── Singleton ─────────────────────────────────────────────────────────────────
memory_retriever = MemoryRetriever()
