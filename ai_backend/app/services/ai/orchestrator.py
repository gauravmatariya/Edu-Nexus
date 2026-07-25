"""
HybridOrchestrator — Backward-Compatible Wrapper
====================================================
Delegates all processing to the new CodeFirstOrchestrator.

The old tier-based routing (LOCAL_FULL, API_ENHANCED, API_REQUIRED,
CHUNKED_MULTI) is replaced by the 5-phase code-first pipeline.
This file maintains the same public API for backward compatibility.
"""

import time
import logging
from typing import Dict, Any, Tuple
from dataclasses import dataclass

logger = logging.getLogger("ai_backend.orchestrator")


@dataclass
class OrchestrationStats:
    """Backward-compatible stats object."""
    start_time: float
    end_time: float = 0.0
    tier_used: str = ""
    local_confidence: float = 0.0
    api_latency_ms: float = 0.0
    model_used: str = "none"
    error: str = ""

    # Code-first pipeline stats
    pct_by_code: float = 100.0
    pct_by_ml: float = 0.0
    pct_by_llm: float = 0.0
    total_forms: int = 0
    total_fields: int = 0
    pipeline_stats: Dict[str, Any] = None

    def __post_init__(self):
        if self.pipeline_stats is None:
            self.pipeline_stats = {}

    @property
    def total_latency_ms(self) -> float:
        if self.end_time == 0.0:
            return (time.time() - self.start_time) * 1000
        return (self.end_time - self.start_time) * 1000


class HybridOrchestrator:
    """
    Backward-compatible wrapper that delegates to CodeFirstOrchestrator.
    All document processing now goes through the code-first pipeline.
    """

    async def analyze(
        self, text: str, metadata: dict, attachments: list = None
    ) -> Tuple[Dict[str, Any], OrchestrationStats]:
        """
        Analyze document using the code-first pipeline.
        Maintains the same return signature as the old orchestrator.
        """
        from app.services.pipeline.pipeline_orchestrator import code_first_orchestrator

        stats = OrchestrationStats(start_time=time.time())

        try:
            result, pipeline_stats = await code_first_orchestrator.analyze(
                text, metadata, attachments
            )

            # Map pipeline stats to backward-compatible format
            summary = pipeline_stats.get("summary", {})
            stats.tier_used = "code_first"
            stats.local_confidence = summary.get("percentByCode", 100.0)
            stats.pct_by_code = summary.get("percentByCode", 100.0)
            stats.pct_by_ml = summary.get("percentByML", 0.0)
            stats.pct_by_llm = summary.get("percentByLLM", 0.0)
            stats.total_forms = summary.get("totalFormsGenerated", 0)
            stats.total_fields = summary.get("totalFieldsGenerated", 0)
            stats.api_latency_ms = summary.get("totalTimeMs", 0)
            stats.pipeline_stats = pipeline_stats
            stats.end_time = time.time()

            # Check if LLM was used at all
            llm_calls = pipeline_stats.get("phases", {}).get("llm", [])
            if llm_calls:
                stats.model_used = "openrouter"
                stats.tier_used = "code_first_with_llm_fallback"
            else:
                stats.model_used = "none"

            # Attach pipeline stats to result for frontend
            result["processingStats"] = {
                "tier": stats.tier_used,
                "percentByCode": round(stats.pct_by_code, 1),
                "percentByML": round(stats.pct_by_ml, 1),
                "percentByLLM": round(stats.pct_by_llm, 1),
                "totalForms": stats.total_forms,
                "totalFields": stats.total_fields,
                "totalTimeMs": round(stats.api_latency_ms),
                "phases": pipeline_stats.get("phases", {}),
            }

            return result, stats

        except Exception as e:
            logger.error(f"Code-first pipeline failed: {e}", exc_info=True)
            stats.error = str(e)
            stats.tier_used = "code_first_error"
            stats.end_time = time.time()

            # Return minimal result
            import uuid
            return {
                "bundleName": metadata.get("fileName", "Document"),
                "modules": [],
                "extractedStructure": {},
                "processingStats": {
                    "tier": "error",
                    "error": str(e),
                },
            }, stats


# Singleton
hybrid_orchestrator = HybridOrchestrator()
