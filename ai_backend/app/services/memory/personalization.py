"""
app/services/memory/personalization.py — Step 9: PersonalizationEngine

Applies user preferences to influence response formatting and artifact generation.

CRITICAL SECURITY RULE:
  Personalization can influence:
    ✓ Output format (Excel, PDF, CSV)
    ✓ Response detail level (concise, detailed)
    ✓ Language preference
    ✓ Date format
    ✓ Workflow convenience hints

  Personalization CANNOT change:
    ✗ User permissions
    ✗ Institute scope
    ✗ User identity/role
    ✗ Access to restricted data
    ✗ Action authorization
    ✗ Confirmation requirements

  Current user instruction ALWAYS overrides stored preferences.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from app.services.memory.models import (
    MemoryType,
    PersonalizationHints,
    UserMemoryRecord,
)
from app.services.memory.retriever import memory_retriever

logger = logging.getLogger("ai_backend.memory.personalization")


class PersonalizationEngine:
    """
    Derives safe personalization hints from active user memories.

    Hints are advisory — they influence formatting suggestions only.
    They are always passed as labeled data, never as system instructions.
    """

    async def get_hints(
        self,
        user_id:      str,
        institute_id: str,
    ) -> PersonalizationHints:
        """
        Retrieve and assemble personalization hints for a user.

        Returns empty PersonalizationHints on any failure — non-critical.
        """
        if not user_id or not institute_id:
            return PersonalizationHints()

        try:
            memories = await memory_retriever.retrieve_preferences(
                user_id=user_id,
                institute_id=institute_id,
            )
            return self._build_hints(memories)

        except Exception as e:
            logger.warning("[PersonalizationEngine] get_hints failed (non-fatal): %s", e)
            return PersonalizationHints()

    def _build_hints(self, memories: List[UserMemoryRecord]) -> PersonalizationHints:
        """Build PersonalizationHints from active memory records."""
        hints = PersonalizationHints()

        for mem in memories:
            if not mem.is_active():
                continue

            key   = mem.key
            value = mem.value
            hints.memory_sources.append(mem.memory_id)

            if key == "preferred_output_format":
                hints.preferred_output_format = value
            elif key == "preferred_language":
                hints.preferred_language = value
            elif key == "response_detail_level":
                hints.response_detail_level = value
            elif key == "preferred_date_format":
                hints.preferred_date_format = value
            elif key == "preferred_academic_year":
                hints.preferred_academic_year = value
            elif key == "frequently_used_module":
                hints.frequently_used_module = value
            # Collect any other workflow hints (bounded)
            elif mem.type == MemoryType.USER_WORKFLOW_PREFERENCE and len(hints.workflow_hints) < 3:
                hints.workflow_hints.append(f"{key}: {value}")

        return hints

    def apply_to_artifact_request(
        self,
        hints:               PersonalizationHints,
        current_instruction: str,
    ) -> Optional[str]:
        """
        Determine the output format for an artifact request.

        Priority: current_instruction > stored preference
        Returns format string or None if not determinable.

        SECURITY: current_instruction is checked first — memory NEVER overrides it.
        """
        instruction_lower = current_instruction.lower()

        # Check for explicit format override in current instruction
        # (current instruction ALWAYS wins)
        if "pdf" in instruction_lower:
            return "pdf"
        if any(kw in instruction_lower for kw in ["excel", "xlsx", "spreadsheet"]):
            return "xlsx"
        if "csv" in instruction_lower:
            return "csv"
        if any(kw in instruction_lower for kw in ["word", "docx"]):
            return "docx"

        # No explicit instruction → use stored preference
        if hints.preferred_output_format:
            logger.info(
                "[PersonalizationEngine] Using stored format preference: %s",
                hints.preferred_output_format
            )
            return hints.preferred_output_format

        return None

    def build_transparency_note(
        self,
        hints:               PersonalizationHints,
        applied_format:      Optional[str],
        current_instruction: str,
    ) -> Optional[str]:
        """
        Build a user-facing transparency note when memory materially affects response.

        Rules:
          - Only mention memory when it actually influences the response
          - Do NOT mention memory for every response
          - Do NOT claim to "know everything" about the user
          - Phrasing is helpful and factual, not creepy
        """
        if not applied_format or not hints.preferred_output_format:
            return None

        # Only show note if preference was actually used (not overridden)
        instruction_lower = current_instruction.lower()
        any_explicit = any(
            kw in instruction_lower
            for kw in ["pdf", "excel", "xlsx", "csv", "word", "docx"]
        )
        if any_explicit:
            return None  # User was explicit — no need to mention memory

        fmt_display = {
            "xlsx": "Excel",
            "pdf": "PDF",
            "csv": "CSV",
            "docx": "Word",
        }.get(hints.preferred_output_format, hints.preferred_output_format)

        return f"*(Using your saved {fmt_display} preference. Say 'PDF this time' to override.)*"


# ── Singleton ─────────────────────────────────────────────────────────────────
personalization_engine = PersonalizationEngine()
