"""
app/services/memory/extractor.py — Step 9: MemoryExtractor

Identifies and saves potential long-term memories from conversation turns.

Conservative policy:
  DEFAULT = DO NOT STORE

Only explicitly stated, clearly appropriate, non-sensitive signals trigger storage.
This extractor runs asynchronously after a response — it NEVER blocks the chat.

Memory categories detected:
  USER_PREFERENCE         — "Remember I prefer Excel", "Always use PDF"
  USER_WORKFLOW_PREFERENCE — "I usually work on Research module first"
  APP_CONTEXT             — "I'm working on academic year 2026-27"
  TASK_PATTERN            — Detected after successful task completion

Security checks before saving:
  1. Value sanitized (no credentials/tokens/admin claims)
  2. Memory type validated
  3. Confidence determined (explicit→HIGH, inferred→LOW)
  4. Expiration set based on type
  5. Source tagged (explicit_user_instruction vs system_inference)

Memory EXTRACTION is NOT the same as memory STORAGE.
The extractor may detect a candidate but decline to save it.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

from app.services.memory.models import (
    FORBIDDEN_MEMORY_PATTERNS,
    MemoryConfidence,
    MemorySource,
    MemoryStatus,
    MemoryType,
    UserMemoryRecord,
    _sanitize_memory_value,
)
from app.services.memory.repository import memory_repository

logger = logging.getLogger("ai_backend.memory.extractor")


# ── Explicit Preference Signal Patterns ───────────────────────────────────────
# These patterns indicate the user explicitly asked to remember something.

EXPLICIT_REMEMBER_PATTERNS = [
    r"\bremember\s+(?:that\s+)?i\s+prefer\b",
    r"\balways\s+(?:use|give|send|make|create|generate)\b",
    r"\bi\s+(?:always|usually)\s+(?:prefer|want|need)\b",
    r"\bsave\s+(?:my\s+)?preference\b",
    r"\bset\s+(?:my\s+)?(?:default|preference)\b",
    r"\bprefer\s+(?:excel|pdf|csv|word|docx|xlsx)\b",
    r"\bremember\s+this\b",
    r"\bयाद\s+रखो\b",     # Hinglish: "remember this"
    r"\bsave\s+kar\b",     # Hinglish: "save this"
    r"\bhamesha\b",        # Hinglish: "always"
]

# ── Revocation Signal Patterns ────────────────────────────────────────────────
REVOKE_PATTERNS = [
    r"\bforget\s+(?:my|that|the)\b",
    r"\bdon'?t\s+remember\b",
    r"\bremove\s+(?:my|that)\s+preference\b",
    r"\bclear\s+(?:my\s+)?(?:preference|memory|setting)\b",
    r"\bbhool\s+jao\b",    # Hinglish: "forget"
    r"\bdelete\s+(?:my\s+)?preference\b",
]

# ── Output Format Detection ───────────────────────────────────────────────────
FORMAT_PATTERNS = {
    "xlsx": [r"\bexcel\b", r"\bxlsx\b", r"\bspreadsheet\b"],
    "pdf":  [r"\bpdf\b", r"\bpdf\s+format\b"],
    "csv":  [r"\bcsv\b", r"\bcomma.separated\b"],
    "docx": [r"\bword\b", r"\bdocx\b", r"\bword\s+document\b"],
}

# ── Academic Year Detection ───────────────────────────────────────────────────
ACADEMIC_YEAR_PATTERN = re.compile(
    r"\b(20\d{2}[-–/](?:20)?\d{2})\b"
)

# ── Module Context Detection ──────────────────────────────────────────────────
MODULE_CONTEXT_KEYWORDS = [
    "research module", "faculty development", "naac", "research form",
    "appraisal", "publication", "conference", "r-module",
]


class MemoryExtractor:
    """
    Conservative memory extractor.

    Runs async, non-blocking after each chat turn.
    On ANY failure: logs warning, continues without crashing.
    """

    async def extract_and_save(
        self,
        user_message:    str,
        assistant_response: str,
        user_id:         str,
        institute_id:    str,
        department_id:   Optional[str] = None,
        conversation_id: Optional[str] = None,
    ) -> List[str]:
        """
        Main entry point. Returns list of memory_ids saved (may be empty).

        This is always called as a background task — it must never raise.
        """
        saved_ids = []

        if not user_id or not institute_id:
            return saved_ids

        try:
            msg_lower = user_message.lower()

            # 1. Check for revocation first
            if self._is_revocation(msg_lower):
                await self._handle_revocation(msg_lower, user_id, institute_id)
                return saved_ids

            # 2. Detect explicit preference signals
            if self._is_explicit_remember(msg_lower):
                candidates = self._extract_preferences(msg_lower, user_message)
                for candidate in candidates:
                    memory_id = await self._save_candidate(
                        candidate, user_id, institute_id, department_id,
                        confidence=MemoryConfidence.HIGH,
                        source=MemorySource.EXPLICIT_USER_INSTRUCTION,
                    )
                    if memory_id:
                        saved_ids.append(memory_id)
            else:
                # 3. Detect implicit context (LOW confidence, shorter TTL)
                candidates = self._extract_context(msg_lower, user_message)
                for candidate in candidates:
                    memory_id = await self._save_candidate(
                        candidate, user_id, institute_id, department_id,
                        confidence=MemoryConfidence.LOW,
                        source=MemorySource.SYSTEM_INFERENCE,
                    )
                    if memory_id:
                        saved_ids.append(memory_id)

        except Exception as e:
            logger.warning("[MemoryExtractor] extract_and_save failed (non-fatal): %s", e)

        if saved_ids:
            logger.info(
                "[MemoryExtractor] Saved %d memories for user=%s",
                len(saved_ids), user_id[:8]
            )
        return saved_ids

    # ── Signal Detection ──────────────────────────────────────────────────────

    def _is_revocation(self, msg_lower: str) -> bool:
        return any(re.search(p, msg_lower) for p in REVOKE_PATTERNS)

    def _is_explicit_remember(self, msg_lower: str) -> bool:
        return any(re.search(p, msg_lower) for p in EXPLICIT_REMEMBER_PATTERNS)

    def _extract_preferences(
        self, msg_lower: str, original_msg: str
    ) -> List[Dict[str, Any]]:
        """Extract explicit preference candidates."""
        candidates = []

        # Output format preference
        for fmt, patterns in FORMAT_PATTERNS.items():
            if any(re.search(p, msg_lower) for p in patterns):
                candidates.append({
                    "type": MemoryType.USER_PREFERENCE,
                    "key":  "preferred_output_format",
                    "value": fmt,
                    "ttl_days": None,  # Forever for explicit format pref
                })
                break  # Only one format preference

        # Language preference (Hinglish signals)
        if any(kw in msg_lower for kw in ["hindi", "hinglish", "english mein", "hindi mein"]):
            lang = "hi" if "hindi" in msg_lower else "en"
            candidates.append({
                "type":  MemoryType.USER_PREFERENCE,
                "key":   "preferred_language",
                "value": lang,
                "ttl_days": None,
            })

        # Response detail preference
        if any(kw in msg_lower for kw in ["detailed", "comprehensive", "full detail"]):
            candidates.append({
                "type":  MemoryType.USER_WORKFLOW_PREFERENCE,
                "key":   "response_detail_level",
                "value": "detailed",
                "ttl_days": 180,
            })
        elif any(kw in msg_lower for kw in ["concise", "brief", "short", "summary only"]):
            candidates.append({
                "type":  MemoryType.USER_WORKFLOW_PREFERENCE,
                "key":   "response_detail_level",
                "value": "concise",
                "ttl_days": 180,
            })

        return candidates

    def _extract_context(
        self, msg_lower: str, original_msg: str
    ) -> List[Dict[str, Any]]:
        """Extract implicit context candidates (LOW confidence, short TTL)."""
        candidates = []

        # Academic year mention
        match = ACADEMIC_YEAR_PATTERN.search(original_msg)
        if match:
            year = match.group(1)
            candidates.append({
                "type":  MemoryType.APP_CONTEXT,
                "key":   "preferred_academic_year",
                "value": year,
                "ttl_days": 7,  # Academic year context expires quickly
            })

        # Module context
        for kw in MODULE_CONTEXT_KEYWORDS:
            if kw in msg_lower:
                candidates.append({
                    "type":  MemoryType.APP_CONTEXT,
                    "key":   "frequently_used_module",
                    "value": kw,
                    "ttl_days": 7,
                })
                break

        return candidates

    # ── Revocation Handler ────────────────────────────────────────────────────

    async def _handle_revocation(
        self, msg_lower: str, user_id: str, institute_id: str
    ):
        """Handle user's request to forget something."""
        try:
            # Detect what to forget
            if any(re.search(p, msg_lower) for p in FORMAT_PATTERNS.get("xlsx", [])):
                await memory_repository.revoke_memory_by_key(
                    user_id, institute_id,
                    MemoryType.USER_PREFERENCE, "preferred_output_format"
                )
                logger.info("[MemoryExtractor] Revoked preferred_output_format for user=%s", user_id[:8])
            elif "preference" in msg_lower or "all" in msg_lower:
                # Revoke all preferences of this type
                for key in ["preferred_output_format", "response_detail_level",
                            "preferred_language", "preferred_date_format"]:
                    await memory_repository.revoke_memory_by_key(
                        user_id, institute_id, MemoryType.USER_PREFERENCE, key
                    )
        except Exception as e:
            logger.warning("[MemoryExtractor] Revocation handler failed (non-fatal): %s", e)

    # ── Save Policy ───────────────────────────────────────────────────────────

    async def _save_candidate(
        self,
        candidate:    Dict[str, Any],
        user_id:      str,
        institute_id: str,
        department_id: Optional[str],
        confidence:   MemoryConfidence,
        source:       MemorySource,
    ) -> Optional[str]:
        """
        Apply full save policy before persisting memory.

        Policy steps:
          1. classify memory type ✓ (already in candidate)
          2. determine scope ✓ (user_id + institute_id)
          3. determine confidence ✓ (passed in)
          4. determine expiration ✓ (from ttl_days)
          5. determine whether it should be stored — final gate
          6. sanitize value
          7. save
        """
        try:
            mem_type = candidate.get("type")
            key      = candidate.get("key", "")
            value    = candidate.get("value", "")
            ttl_days = candidate.get("ttl_days")

            # Gate 1: All required fields present
            if not all([mem_type, key, value]):
                return None

            # Gate 2: Value sanitization (raises ValueError if malicious)
            try:
                value = _sanitize_memory_value(str(value))
            except ValueError as ve:
                logger.warning("[MemoryExtractor] Sanitization blocked: %s", ve)
                return None

            # Gate 3: LOW confidence inferred memories only saved for app context
            if confidence == MemoryConfidence.LOW and mem_type == MemoryType.USER_PREFERENCE:
                # Don't auto-save inferred preferences as permanent
                logger.debug("[MemoryExtractor] Skipping LOW confidence preference (policy: do not store)")
                return None

            # Gate 4: Calculate expiry
            expires_at = None
            if ttl_days and ttl_days > 0:
                expires_at = datetime.now(timezone.utc) + timedelta(days=ttl_days)

            # Gate 5: Build record
            record = UserMemoryRecord(
                user_id=user_id,
                institute_id=institute_id,
                department_id=department_id,
                type=mem_type,
                key=key,
                value=value,
                confidence=confidence,
                source=source,
                status=MemoryStatus.ACTIVE,
                expires_at=expires_at,
            )

            # Gate 6: Save
            success = await memory_repository.save_memory(record)
            if success:
                logger.info(
                    "[MemoryExtractor] Saved %s memory: key=%s conf=%s",
                    mem_type.value, key, confidence.value
                )
                return record.memory_id

        except Exception as e:
            logger.warning("[MemoryExtractor] _save_candidate failed (non-fatal): %s", e)

        return None

    async def save_approved_mapping(
        self,
        user_id:               str,
        institute_id:          str,
        form_id:               str,
        form_version:          str,
        source_schema_version: str,
        field_label:           str,
        field_key:             str,
        source_path:           str,
        confidence:            float = 1.0,
    ) -> bool:
        """
        Save an approved field mapping after user confirmation in autofill.
        Called from the autofill flow when user approves a mapping.
        """
        try:
            from app.services.memory.models import UserMappingMemoryRecord
            record = UserMappingMemoryRecord(
                user_id=user_id,
                institute_id=institute_id,
                form_id=form_id,
                form_version=form_version,
                source_schema_version=source_schema_version,
                field_label=field_label,
                field_key=field_key,
                source_path=source_path,
                confidence=confidence,
                status="APPROVED",
            )
            return await memory_repository.save_mapping(record)
        except Exception as e:
            logger.warning("[MemoryExtractor] save_approved_mapping failed (non-fatal): %s", e)
            return False


# ── Singleton ─────────────────────────────────────────────────────────────────
memory_extractor = MemoryExtractor()
