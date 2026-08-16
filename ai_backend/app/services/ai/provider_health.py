"""
app/services/ai/provider_health.py — Provider Health State Machine

Tracks the health of each provider with a state machine:
  HEALTHY → DEGRADED → RATE_LIMITED / TIMEOUT / UNAVAILABLE

Features:
- Per-provider health state with auto-recovery (cooldown windows)
- Rate-limit window tracking (RPM / RPD)
- Exponential backoff for repeated failures
- Thread-safe state transitions (asyncio-compatible)
- NEVER exposes API keys in health state
"""

from __future__ import annotations

import time
import logging
from collections import deque
from enum import Enum
from dataclasses import dataclass, field
from typing import Dict, Deque

logger = logging.getLogger("ai_backend.provider_health")


# ── States ────────────────────────────────────────────────────────────────────

class ProviderHealthState(str, Enum):
    HEALTHY      = "healthy"
    DEGRADED     = "degraded"          # 1 recent failure, still usable
    RATE_LIMITED = "rate_limited"      # 429 received, in cooldown
    TIMEOUT      = "timeout"           # Network/timeout failure, in cooldown
    UNAVAILABLE  = "unavailable"       # 5xx or repeated failures
    DISABLED     = "disabled"          # No API key / manually disabled


# ── Per-Provider State Record ─────────────────────────────────────────────────

@dataclass
class ProviderHealthRecord:
    provider: str
    state: ProviderHealthState = ProviderHealthState.HEALTHY
    
    # Cooldown: can't be used until this timestamp
    cooldown_until: float = 0.0
    
    # Failure tracking
    consecutive_failures: int = 0
    total_failures: int = 0
    last_failure_reason: str = ""
    last_failure_at: float = 0.0
    
    # Success tracking
    total_successes: int = 0
    last_success_at: float = 0.0
    
    # Latency (rolling)
    recent_latencies: Deque[float] = field(default_factory=lambda: deque(maxlen=20))
    
    # Rate-limit window (requests in last 60s)
    recent_request_times: Deque[float] = field(default_factory=lambda: deque(maxlen=200))
    
    def is_available(self) -> bool:
        """True if the provider can accept a request right now."""
        if self.state == ProviderHealthState.DISABLED:
            return False
        if self.cooldown_until and time.time() < self.cooldown_until:
            return False
        # Auto-recover from transient states
        if self.state in (
            ProviderHealthState.RATE_LIMITED,
            ProviderHealthState.TIMEOUT,
            ProviderHealthState.UNAVAILABLE,
        ):
            if time.time() >= self.cooldown_until:
                # Auto-recover
                self.state = ProviderHealthState.DEGRADED  # Not fully healthy until success
                self.cooldown_until = 0.0
        return True
    
    def avg_latency_ms(self) -> float:
        if not self.recent_latencies:
            return 0.0
        return sum(self.recent_latencies) / len(self.recent_latencies)
    
    def request_count_last_60s(self) -> int:
        cutoff = time.time() - 60
        return sum(1 for t in self.recent_request_times if t > cutoff)


# ── Health Tracker ────────────────────────────────────────────────────────────

class ProviderHealthTracker:
    """
    Central health tracker for all AI providers.
    
    Thread-safe via asyncio (single-threaded event loop).
    Does NOT hold any API keys.
    """
    
    # Cooldown durations (seconds)
    RATE_LIMIT_COOLDOWN_S = 60       # 1 minute for 429
    TIMEOUT_COOLDOWN_S    = 30       # 30 seconds for timeout
    FAILURE_COOLDOWN_S    = 20       # 20 seconds for other failures
    MAX_COOLDOWN_S        = 300      # 5-minute cap
    
    # Failure thresholds
    DEGRADED_THRESHOLD    = 1        # After 1 failure → DEGRADED
    UNAVAILABLE_THRESHOLD = 3        # After 3 consecutive → UNAVAILABLE
    
    def __init__(self):
        self._records: Dict[str, ProviderHealthRecord] = {}
    
    def _get(self, provider: str) -> ProviderHealthRecord:
        if provider not in self._records:
            self._records[provider] = ProviderHealthRecord(provider=provider)
        return self._records[provider]
    
    def report_success(self, provider: str, latency_ms: float):
        """Report a successful provider call."""
        rec = self._get(provider)
        rec.total_successes += 1
        rec.last_success_at = time.time()
        rec.consecutive_failures = 0
        rec.recent_latencies.append(latency_ms)
        rec.recent_request_times.append(time.time())
        
        # Recover to HEALTHY after success
        if rec.state in (ProviderHealthState.DEGRADED, ProviderHealthState.TIMEOUT):
            rec.state = ProviderHealthState.HEALTHY
            rec.cooldown_until = 0.0
            logger.info(f"[ProviderHealth] {provider}: Recovered to HEALTHY after success (latency={latency_ms:.0f}ms)")
    
    def report_failure(self, provider: str, reason: str = ""):
        """Report a generic failure (non-rate-limit)."""
        rec = self._get(provider)
        rec.total_failures += 1
        rec.consecutive_failures += 1
        rec.last_failure_reason = reason
        rec.last_failure_at = time.time()
        
        if rec.consecutive_failures >= self.UNAVAILABLE_THRESHOLD:
            cooldown = min(self.FAILURE_COOLDOWN_S * rec.consecutive_failures, self.MAX_COOLDOWN_S)
            rec.state = ProviderHealthState.UNAVAILABLE
            rec.cooldown_until = time.time() + cooldown
            logger.error(f"[ProviderHealth] {provider}: UNAVAILABLE (failures={rec.consecutive_failures}, cooldown={cooldown:.0f}s) — {reason}")
        elif rec.consecutive_failures >= self.DEGRADED_THRESHOLD:
            rec.state = ProviderHealthState.DEGRADED
            logger.warning(f"[ProviderHealth] {provider}: DEGRADED (failures={rec.consecutive_failures}) — {reason}")
    
    def report_rate_limited(self, provider: str, retry_after_s: float = None):
        """Report a 429 rate limit response."""
        rec = self._get(provider)
        cooldown = retry_after_s if retry_after_s else self.RATE_LIMIT_COOLDOWN_S
        cooldown = min(cooldown, self.MAX_COOLDOWN_S)
        rec.state = ProviderHealthState.RATE_LIMITED
        rec.cooldown_until = time.time() + cooldown
        rec.total_failures += 1
        rec.last_failure_reason = "rate_limited"
        rec.last_failure_at = time.time()
        logger.warning(f"[ProviderHealth] {provider}: RATE_LIMITED — cooldown {cooldown:.0f}s")
    
    def report_timeout(self, provider: str):
        """Report a network timeout."""
        rec = self._get(provider)
        rec.total_failures += 1
        rec.consecutive_failures += 1
        rec.last_failure_reason = "timeout"
        rec.last_failure_at = time.time()
        cooldown = min(self.TIMEOUT_COOLDOWN_S * rec.consecutive_failures, self.MAX_COOLDOWN_S)
        rec.state = ProviderHealthState.TIMEOUT
        rec.cooldown_until = time.time() + cooldown
        logger.warning(f"[ProviderHealth] {provider}: TIMEOUT — cooldown {cooldown:.0f}s")
    
    def mark_disabled(self, provider: str):
        """Permanently disable a provider (no API key, etc.)."""
        rec = self._get(provider)
        rec.state = ProviderHealthState.DISABLED
    
    def is_available(self, provider: str) -> bool:
        """Check if a provider is available for new requests."""
        return self._get(provider).is_available()
    
    def get_state(self, provider: str) -> ProviderHealthState:
        rec = self._get(provider)
        rec.is_available()  # Trigger auto-recovery check
        return rec.state
    
    def get_all_states(self) -> Dict[str, dict]:
        result = {}
        for name, rec in self._records.items():
            rec.is_available()  # Trigger auto-recovery
            result[name] = {
                "state": rec.state,
                "consecutive_failures": rec.consecutive_failures,
                "total_failures": rec.total_failures,
                "total_successes": rec.total_successes,
                "avg_latency_ms": round(rec.avg_latency_ms(), 1),
                "cooldown_remaining_s": max(0.0, round(rec.cooldown_until - time.time(), 1)) if rec.cooldown_until else 0.0,
                "available": rec.is_available(),
            }
        return result
    
    def record_request(self, provider: str):
        """Track that a request was made (for RPM accounting)."""
        rec = self._get(provider)
        rec.recent_request_times.append(time.time())


# ── Singleton ─────────────────────────────────────────────────────────────────

provider_health = ProviderHealthTracker()
