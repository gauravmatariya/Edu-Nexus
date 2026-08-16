"""
app/services/ai/provider_observability.py — Per-Call Observability

Records structured telemetry for every AI provider call.

Security invariant: NEVER records API keys, secrets, prompt content, or user PII.
Recorded fields are operational metadata only.
"""

from __future__ import annotations

import time
import uuid
import logging
from collections import deque
from dataclasses import dataclass, field
from typing import Deque, Dict, List, Optional, Any

logger = logging.getLogger("ai_backend.provider_observability")


@dataclass
class ProviderCallRecord:
    """One recorded AI provider call — no secrets, no user data."""
    record_id: str
    provider: str
    model: str
    agent: str                   # Which agent triggered this call
    task_id: Optional[str]       # TaskContext.task_id (None for non-agent calls)
    latency_ms: float
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    status: str                  # "success" | "error" | "timeout" | "rate_limited"
    fallback_used: bool          # Was this a fallback from primary provider?
    fallback_from: Optional[str] # Which provider failed before this one
    error_code: Optional[int]    # HTTP status code if error
    timestamp: float = field(default_factory=time.time)


class ProviderObservability:
    """
    Rolling window of provider call records for operational analytics.
    
    Thread-safe via asyncio single-thread model.
    Does NOT store: API keys, prompt text, completion text, user IDs, institute IDs.
    """
    
    MAX_RECORDS = 500  # Rolling window size
    
    def __init__(self):
        self._records: Deque[ProviderCallRecord] = deque(maxlen=self.MAX_RECORDS)
        self._provider_totals: Dict[str, Dict[str, Any]] = {}
    
    def record(
        self,
        provider: str,
        model: str,
        latency_ms: float,
        status: str,
        agent: str = "unknown",
        task_id: Optional[str] = None,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
        total_tokens: int = 0,
        fallback_used: bool = False,
        fallback_from: Optional[str] = None,
        error_code: Optional[int] = None,
    ) -> str:
        """
        Record a provider call. Returns the record_id.
        
        SECURITY: No API keys, prompt content, or user PII are accepted as parameters.
        """
        record_id = str(uuid.uuid4())[:12]
        rec = ProviderCallRecord(
            record_id=record_id,
            provider=provider,
            model=model,
            agent=agent,
            task_id=task_id,
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            status=status,
            fallback_used=fallback_used,
            fallback_from=fallback_from,
            error_code=error_code,
        )
        self._records.append(rec)
        self._update_totals(rec)
        
        log_msg = (
            f"[OBS] provider={provider} model={model} agent={agent} "
            f"status={status} latency={latency_ms:.0f}ms "
            f"tokens={total_tokens} fallback={fallback_used}"
        )
        if status == "success":
            logger.info(log_msg)
        else:
            logger.warning(f"{log_msg} error_code={error_code}")
        
        return record_id
    
    def _update_totals(self, rec: ProviderCallRecord):
        p = rec.provider
        if p not in self._provider_totals:
            self._provider_totals[p] = {
                "total_calls": 0, "successes": 0, "errors": 0,
                "total_tokens": 0, "total_latency_ms": 0.0, "fallbacks": 0,
            }
        t = self._provider_totals[p]
        t["total_calls"] += 1
        t["total_tokens"] += rec.total_tokens
        t["total_latency_ms"] += rec.latency_ms
        t["fallbacks"] += int(rec.fallback_used)
        if rec.status == "success":
            t["successes"] += 1
        else:
            t["errors"] += 1
    
    def get_provider_stats(self, provider: Optional[str] = None) -> Dict:
        """Returns aggregated stats per provider (or all providers)."""
        stats = {}
        providers = [provider] if provider else list(self._provider_totals.keys())
        for p in providers:
            t = self._provider_totals.get(p)
            if not t or t["total_calls"] == 0:
                continue
            stats[p] = {
                **t,
                "avg_latency_ms": round(t["total_latency_ms"] / t["total_calls"], 1),
                "success_rate": round(t["successes"] / t["total_calls"] * 100, 1),
            }
        return stats
    
    def get_recent(self, n: int = 20) -> List[Dict]:
        """Return the N most recent call records (serialized, no secrets)."""
        recent = list(self._records)[-n:]
        return [
            {
                "record_id": r.record_id,
                "provider": r.provider,
                "model": r.model,
                "agent": r.agent,
                "task_id": r.task_id,
                "latency_ms": r.latency_ms,
                "total_tokens": r.total_tokens,
                "status": r.status,
                "fallback_used": r.fallback_used,
                "fallback_from": r.fallback_from,
                "error_code": r.error_code,
                "timestamp": r.timestamp,
            }
            for r in recent
        ]
    
    def get_agent_stats(self) -> Dict[str, Dict]:
        """Aggregated stats grouped by agent name."""
        agent_stats: Dict[str, Dict] = {}
        for rec in self._records:
            a = rec.agent
            if a not in agent_stats:
                agent_stats[a] = {"total_calls": 0, "total_tokens": 0, "total_latency_ms": 0.0}
            agent_stats[a]["total_calls"] += 1
            agent_stats[a]["total_tokens"] += rec.total_tokens
            agent_stats[a]["total_latency_ms"] += rec.latency_ms
        for a, s in agent_stats.items():
            if s["total_calls"] > 0:
                s["avg_latency_ms"] = round(s["total_latency_ms"] / s["total_calls"], 1)
        return agent_stats


# ── Singleton ─────────────────────────────────────────────────────────────────

provider_observability = ProviderObservability()
