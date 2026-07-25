"""
Pipeline Logger — Per-Stage Observability
==========================================
Structured logging for every run of the Code-First pipeline.
Every stage logs: start/end time, library used, results, errors.
Answers: "Why did this field get mapped this way, and was the LLM involved?"
"""

import uuid
import time
import json
import logging
from typing import Dict, Any, List, Optional
from dataclasses import dataclass, field, asdict

logger = logging.getLogger("ai_backend.pipeline")


@dataclass
class StageLog:
    """Log for a single pipeline stage."""
    name: str
    start_ms: float = 0.0
    end_ms: float = 0.0
    items_in: int = 0
    items_out: int = 0
    avg_confidence: float = 0.0
    low_confidence_count: int = 0
    errors: List[str] = field(default_factory=list)
    details: Dict[str, Any] = field(default_factory=dict)

    @property
    def duration_ms(self) -> float:
        return self.end_ms - self.start_ms


@dataclass
class LLMCallLog:
    """Log for a single LLM fallback call."""
    trigger_reason: str = ""
    threshold: float = 0.0
    actual_confidence: float = 0.0
    cache_hit: bool = False
    latency_ms: float = 0.0
    prompt_summary: str = ""
    model_used: str = ""


@dataclass
class PipelineRunLog:
    """Complete log for one pipeline run."""
    run_id: str = field(default_factory=lambda: str(uuid.uuid4())[:12])
    file_name: str = ""
    file_format: str = ""
    total_start_ms: float = 0.0
    total_end_ms: float = 0.0

    # Per-stage
    parse: Optional[StageLog] = None
    structure: Optional[StageLog] = None
    fields: Optional[StageLog] = None
    ml: Optional[StageLog] = None
    llm_calls: List[LLMCallLog] = field(default_factory=list)

    # Summary
    total_forms: int = 0
    total_fields: int = 0
    fields_by_code: int = 0
    fields_by_ml: int = 0
    fields_by_llm: int = 0

    @property
    def total_time_ms(self) -> float:
        return self.total_end_ms - self.total_start_ms

    @property
    def pct_by_code(self) -> float:
        total = self.fields_by_code + self.fields_by_ml + self.fields_by_llm
        return (self.fields_by_code / total * 100) if total > 0 else 100.0

    @property
    def pct_by_ml(self) -> float:
        total = self.fields_by_code + self.fields_by_ml + self.fields_by_llm
        return (self.fields_by_ml / total * 100) if total > 0 else 0.0

    @property
    def pct_by_llm(self) -> float:
        total = self.fields_by_code + self.fields_by_ml + self.fields_by_llm
        return (self.fields_by_llm / total * 100) if total > 0 else 0.0

    def to_dict(self) -> Dict[str, Any]:
        """Serialize the full log for API response or storage."""
        return {
            "runId": self.run_id,
            "fileName": self.file_name,
            "fileFormat": self.file_format,
            "phases": {
                "parse": asdict(self.parse) if self.parse else None,
                "structure": asdict(self.structure) if self.structure else None,
                "fields": asdict(self.fields) if self.fields else None,
                "ml": asdict(self.ml) if self.ml else None,
                "llm": [asdict(c) for c in self.llm_calls],
            },
            "summary": {
                "totalFormsGenerated": self.total_forms,
                "totalFieldsGenerated": self.total_fields,
                "fieldsByCode": self.fields_by_code,
                "fieldsByML": self.fields_by_ml,
                "fieldsByLLM": self.fields_by_llm,
                "percentByCode": round(self.pct_by_code, 1),
                "percentByML": round(self.pct_by_ml, 1),
                "percentByLLM": round(self.pct_by_llm, 1),
                "totalTimeMs": round(self.total_time_ms),
            },
        }

    def emit(self):
        """Log the full run summary to the structured logger."""
        summary = self.to_dict()["summary"]
        logger.info(
            f"Pipeline [{self.run_id}] '{self.file_name}': "
            f"{summary['totalFormsGenerated']} forms, {summary['totalFieldsGenerated']} fields | "
            f"Code={summary['percentByCode']}% ML={summary['percentByML']}% LLM={summary['percentByLLM']}% | "
            f"{summary['totalTimeMs']}ms"
        )
        if self.llm_calls:
            for call in self.llm_calls:
                logger.info(
                    f"  LLM call: reason='{call.trigger_reason}' "
                    f"threshold={call.threshold} actual={call.actual_confidence} "
                    f"cache={'HIT' if call.cache_hit else 'MISS'} latency={call.latency_ms:.0f}ms"
                )


def create_stage_timer(name: str) -> StageLog:
    """Create a new stage log with start time set to now."""
    return StageLog(name=name, start_ms=time.time() * 1000)


def finish_stage(stage: StageLog) -> StageLog:
    """Mark a stage as finished."""
    stage.end_ms = time.time() * 1000
    return stage
