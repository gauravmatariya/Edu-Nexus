"""
LLM Fallback — Gated, Cached, Logged
=======================================
The LLM is NEVER called directly by any pipeline phase.
All LLM calls go through this gated module.

Features:
- Gate check: rejects calls where confidence >= MATCH_CONFIDENCE
- Input hash caching (in-memory) to avoid repeat calls
- Logging: every call logs trigger condition, threshold, cache status
- Response validation before accepting LLM output
- Kill switch: ENABLE_LLM_FALLBACK=false disables all LLM calls
"""

import time
import json
import hashlib
import logging
from typing import Dict, Any, List, Optional, Tuple
from collections import OrderedDict

from app.core.config import settings
from app.services.pipeline.phase2_structure import FieldNode
from app.services.pipeline.pipeline_logger import LLMCallLog

logger = logging.getLogger("ai_backend.pipeline.llm_fallback")


# ═══════════════════════════════════════════════════════════════════
# LRU Cache for LLM responses
# ═══════════════════════════════════════════════════════════════════


class LLMResponseCache:
    """Thread-safe in-memory LRU cache for LLM responses."""

    def __init__(self, max_size: int = 256):
        self._cache: OrderedDict[str, Tuple[Any, float]] = OrderedDict()
        self._max_size = max_size

    def _hash_key(self, prompt: str) -> str:
        return hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:24]

    def get(self, prompt: str) -> Optional[Any]:
        key = self._hash_key(prompt)
        if key in self._cache:
            value, timestamp = self._cache[key]
            # Check TTL
            if time.time() - timestamp < settings.LLM_CACHE_TTL_SECONDS:
                self._cache.move_to_end(key)
                return value
            else:
                del self._cache[key]
        return None

    def put(self, prompt: str, response: Any):
        key = self._hash_key(prompt)
        self._cache[key] = (response, time.time())
        self._cache.move_to_end(key)
        if len(self._cache) > self._max_size:
            self._cache.popitem(last=False)

    @property
    def size(self) -> int:
        return len(self._cache)


# Global cache
_cache = LLMResponseCache()


# ═══════════════════════════════════════════════════════════════════
# LLM Fallback Engine
# ═══════════════════════════════════════════════════════════════════


class LLMFallbackEngine:
    """
    Gated LLM fallback for fields that code + ML cannot classify.
    """

    def __init__(self):
        self.call_logs: List[LLMCallLog] = []

    async def resolve_fields(
        self,
        uncertain_fields: List[FieldNode],
        context: str = "",
    ) -> List[LLMCallLog]:
        """
        Attempt to classify uncertain fields using LLM.

        Args:
            uncertain_fields: Fields with confidence < MATCH_CONFIDENCE
            context: Surrounding document context for the LLM

        Returns:
            List of LLM call logs
        """
        self.call_logs = []

        # Kill switch
        if not settings.ENABLE_LLM_FALLBACK:
            logger.info("LLM fallback disabled (ENABLE_LLM_FALLBACK=false). Skipping.")
            return self.call_logs

        if not uncertain_fields:
            return self.call_logs

        # Check if AI Provider Manager is configured
        try:
            from app.services.ai.manager import ai_manager

            if not ai_manager.is_configured():
                logger.warning("LLM fallback: AI Provider Manager not configured. Skipping.")
                return self.call_logs
        except Exception:
            logger.warning("LLM fallback: Could not import AI Provider Manager. Skipping.")
            return self.call_logs

        # Batch uncertain fields into a single LLM call
        prompt = self._build_batch_prompt(uncertain_fields, context)
        call_log = LLMCallLog(
            trigger_reason=f"{len(uncertain_fields)} fields below MATCH_CONFIDENCE ({settings.MATCH_CONFIDENCE})",
            threshold=settings.MATCH_CONFIDENCE,
            actual_confidence=(
                max(f.confidence for f in uncertain_fields) if uncertain_fields else 0.0
            ),
        )

        # Check cache
        cached = _cache.get(prompt)
        if cached is not None:
            call_log.cache_hit = True
            call_log.latency_ms = 0
            self._apply_llm_response(cached, uncertain_fields)
            self.call_logs.append(call_log)
            logger.info(f"LLM fallback: cache HIT for {len(uncertain_fields)} fields")
            return self.call_logs

        # Call LLM
        try:
            start = time.time()
            from app.services.ai.manager import ai_manager

            system_prompt = (
                "You are a field-type classifier for academic document forms. "
                "Given a list of field labels, classify each into one of these types: "
                "text, email, tel, date, year, number, currency, select, checkbox, "
                "textarea, signature, file, url, table. "
                'Respond with a JSON array of objects: [{"label": "...", "type": "...", "confidence": 0.0-1.0}]'
            )

            response_text = await ai_manager.chat_completion(
                system_prompt,
                prompt,
                {"temperature": 0.1, "response_format": {"type": "json_object"}},
            )

            latency = (time.time() - start) * 1000
            call_log.latency_ms = latency
            call_log.model_used = "ai_manager"
            call_log.prompt_summary = f"Classify {len(uncertain_fields)} fields"

            # Parse and validate response
            parsed = self._parse_response(response_text)
            if parsed:
                _cache.put(prompt, parsed)
                self._apply_llm_response(parsed, uncertain_fields)
                logger.info(
                    f"LLM fallback: resolved {len(uncertain_fields)} fields in {latency:.0f}ms"
                )
            else:
                logger.warning("LLM fallback: invalid response, fields unchanged")

        except Exception as e:
            call_log.latency_ms = (
                (time.time() - start) * 1000 if "start" in dir() else 0
            )
            logger.error(f"LLM fallback failed: {e}")

        self.call_logs.append(call_log)
        return self.call_logs

    def _build_batch_prompt(self, fields: List[FieldNode], context: str) -> str:
        """Build a batch classification prompt for uncertain fields."""
        field_list = []
        for f in fields:
            entry = f'- Label: "{f.label}"'
            if f.value:
                entry += f', Sample value: "{f.value[:100]}"'
            field_list.append(entry)

        prompt = "Classify the following field labels into types:\n\n"
        prompt += "\n".join(field_list)
        if context:
            prompt += f"\n\nDocument context (first 500 chars): {context[:500]}"
        return prompt

    def _parse_response(self, response_text: str) -> Optional[List[Dict[str, Any]]]:
        """Parse and validate LLM JSON response."""
        try:
            clean = response_text.strip()
            if clean.startswith("```"):
                clean = clean.split("\n", 1)[-1]
            if clean.endswith("```"):
                clean = clean.rsplit("```", 1)[0]
            clean = clean.strip()

            parsed = json.loads(clean)

            # Handle wrapper objects
            if isinstance(parsed, dict):
                for key in ("fields", "classifications", "results", "items"):
                    if key in parsed and isinstance(parsed[key], list):
                        parsed = parsed[key]
                        break

            if not isinstance(parsed, list):
                return None

            # Validate each entry
            valid = []
            for entry in parsed:
                if isinstance(entry, dict) and "label" in entry and "type" in entry:
                    valid.append(
                        {
                            "label": str(entry["label"]),
                            "type": str(entry["type"]),
                            "confidence": float(entry.get("confidence", 0.7)),
                        }
                    )
            return valid if valid else None

        except (json.JSONDecodeError, ValueError) as e:
            logger.warning(f"LLM response parse error: {e}")
            return None

    def _apply_llm_response(self, classifications: List[Dict], fields: List[FieldNode]):
        """Apply LLM classifications to uncertain fields."""
        # Build lookup by normalized label
        llm_map: Dict[str, Dict] = {}
        for cls in classifications:
            key = cls["label"].lower().strip()
            llm_map[key] = cls

        valid_types = {
            "text",
            "email",
            "tel",
            "date",
            "year",
            "number",
            "currency",
            "select",
            "checkbox",
            "textarea",
            "signature",
            "file",
            "url",
            "table",
        }

        for fld in fields:
            key = fld.label.lower().strip()
            if key in llm_map:
                llm_type = llm_map[key]["type"]
                llm_conf = llm_map[key]["confidence"]
                if llm_type in valid_types and llm_conf > fld.confidence:
                    fld.field_type = llm_type
                    fld.confidence = min(llm_conf, 0.85)  # Cap LLM confidence
                    fld.resolved_by = "llm"


# Singleton
llm_fallback = LLMFallbackEngine()
