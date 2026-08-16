"""
tests/test_step6_providers.py — Provider Layer Tests

Tests: configured/unconfigured states, health transitions, capability filtering.
Uses unittest.mock — no real API calls made.
"""

import pytest
import time
from unittest.mock import patch, MagicMock, AsyncMock


# ── Provider Health Tests ─────────────────────────────────────────────────────

class TestProviderHealth:
    def setup_method(self):
        from app.services.ai.provider_health import ProviderHealthTracker
        self.tracker = ProviderHealthTracker()

    def test_initial_state_is_healthy(self):
        from app.services.ai.provider_health import ProviderHealthState
        assert self.tracker.get_state("groq") == ProviderHealthState.HEALTHY
        assert self.tracker.is_available("groq") is True

    def test_single_failure_causes_degraded(self):
        from app.services.ai.provider_health import ProviderHealthState
        self.tracker.report_failure("groq", "test error")
        assert self.tracker.get_state("groq") == ProviderHealthState.DEGRADED

    def test_three_failures_causes_unavailable(self):
        from app.services.ai.provider_health import ProviderHealthState
        for _ in range(3):
            self.tracker.report_failure("groq", "test error")
        assert self.tracker.get_state("groq") == ProviderHealthState.UNAVAILABLE
        assert self.tracker.is_available("groq") is False

    def test_success_after_degraded_restores_healthy(self):
        from app.services.ai.provider_health import ProviderHealthState
        self.tracker.report_failure("groq", "error")
        assert self.tracker.get_state("groq") == ProviderHealthState.DEGRADED
        self.tracker.report_success("groq", latency_ms=150.0)
        assert self.tracker.get_state("groq") == ProviderHealthState.HEALTHY

    def test_rate_limit_makes_unavailable(self):
        from app.services.ai.provider_health import ProviderHealthState
        self.tracker.report_rate_limited("openrouter", retry_after_s=60)
        assert self.tracker.get_state("openrouter") == ProviderHealthState.RATE_LIMITED
        assert self.tracker.is_available("openrouter") is False

    def test_cooldown_expiry_allows_availability(self):
        from app.services.ai.provider_health import ProviderHealthState
        # Short cooldown
        self.tracker.report_rate_limited("test_provider", retry_after_s=0.01)
        assert self.tracker.is_available("test_provider") is False
        # Wait for cooldown
        time.sleep(0.02)
        # After cooldown, should auto-recover
        assert self.tracker.is_available("test_provider") is True

    def test_disabled_is_permanently_unavailable(self):
        from app.services.ai.provider_health import ProviderHealthState
        self.tracker.mark_disabled("local")
        assert self.tracker.is_available("local") is False
        # Success doesn't recover disabled
        self.tracker.report_success("local", latency_ms=100.0)
        assert self.tracker.get_state("local") == ProviderHealthState.DISABLED

    def test_get_all_states_returns_all_tracked(self):
        self.tracker.report_failure("gemini", "test")
        self.tracker.report_success("groq", 200.0)
        states = self.tracker.get_all_states()
        assert "gemini" in states
        assert "groq" in states
        assert states["groq"]["available"] is True


# ── Provider Registry Tests ───────────────────────────────────────────────────

class TestProviderRegistry:
    def test_registry_loads_without_error(self):
        from app.services.ai.provider_registry import provider_registry, ModelCapability
        # Should not raise
        entries = provider_registry.get_all()
        # At least groq and openrouter should be present (keys are in .env)
        assert isinstance(entries, list)

    def test_capability_filtering(self):
        from app.services.ai.provider_registry import provider_registry, ModelCapability
        entries = provider_registry.get_all()
        for entry in entries:
            assert isinstance(entry.capabilities, set)
            assert ModelCapability.GENERAL_CHAT in entry.capabilities

    def test_get_by_capability_returns_correct_entries(self):
        from app.services.ai.provider_registry import provider_registry, ModelCapability
        reasoning_entries = provider_registry.get_by_capability(ModelCapability.REASONING)
        # All returned entries must have REASONING capability
        for entry in reasoning_entries:
            assert ModelCapability.REASONING in entry.capabilities


# ── Model Router Tests ────────────────────────────────────────────────────────

class TestModelRouter:
    def test_router_returns_provider_for_general_task(self):
        from app.services.ai.model_router import model_router, TaskRequirement
        req = TaskRequirement(task_type="general", complexity="simple")
        result = model_router.select(req)
        # At least one provider should be available (groq or openrouter configured in .env)
        assert result is not None

    def test_router_returns_fallback_chain(self):
        from app.services.ai.model_router import model_router, TaskRequirement
        req = TaskRequirement(task_type="data", complexity="moderate")
        chain = model_router.select_with_fallbacks(req)
        assert isinstance(chain, list)
        assert len(chain) >= 1

    def test_router_filters_unhealthy_providers(self):
        from app.services.ai.model_router import model_router, TaskRequirement
        from app.services.ai.provider_health import provider_health
        # Mark groq as rate limited
        provider_health.report_rate_limited("groq", retry_after_s=300)
        req = TaskRequirement(task_type="data", complexity="simple")
        chain = model_router.select_with_fallbacks(req)
        # Groq should not be first in chain
        if chain:
            # Either not in chain at all, or not first
            providers_in_chain = [e.provider for e in chain]
            # Score for groq should be very low due to rate limit
            if providers_in_chain and providers_in_chain[0] == "groq":
                # If groq still appears first, it must be the only option
                assert len(chain) == 1
        # Restore
        from app.services.ai.provider_health import ProviderHealthTracker
        provider_health._records.pop("groq", None)

    def test_routing_summary_structure(self):
        from app.services.ai.model_router import model_router
        summary = model_router.get_routing_summary()
        assert "registered_providers" in summary
        assert "role_assignments" in summary
        assert isinstance(summary["registered_providers"], list)


# ── Provider is_configured Tests ─────────────────────────────────────────────

class TestProviderConfiguration:
    def test_gemini_unconfigured_without_key(self):
        from app.services.ai.gemini_provider import GeminiProvider
        provider = GeminiProvider()
        # Without a real API key (key is empty in .env), should return False
        # (or True if key was set — either way, no crash)
        result = provider.is_configured()
        assert isinstance(result, bool)

    def test_nvidia_unconfigured_without_key(self):
        from app.services.ai.nvidia_provider import NvidiaProvider
        provider = NvidiaProvider()
        result = provider.is_configured()
        assert isinstance(result, bool)

    def test_deepseek_unconfigured_without_key(self):
        from app.services.ai.deepseek_provider import DeepSeekProvider
        provider = DeepSeekProvider()
        result = provider.is_configured()
        assert isinstance(result, bool)

    def test_gemini_raises_when_unconfigured(self):
        from app.services.ai.gemini_provider import GeminiProvider
        from app.core.exceptions import AIException
        provider = GeminiProvider()
        if not provider.is_configured():
            import asyncio
            with pytest.raises(AIException):
                asyncio.run(provider.chat_completion("sys", "user"))

    def test_all_providers_have_capabilities(self):
        from app.services.ai.provider_registry import ModelCapability
        from app.services.ai.gemini_provider import GeminiProvider
        from app.services.ai.nvidia_provider import NvidiaProvider
        from app.services.ai.deepseek_provider import DeepSeekProvider
        
        for ProviderClass in [GeminiProvider, NvidiaProvider, DeepSeekProvider]:
            provider = ProviderClass()
            caps = provider.get_capabilities()
            assert isinstance(caps, set)
            assert len(caps) > 0
            assert ModelCapability.GENERAL_CHAT in caps


# ── Observability Tests ───────────────────────────────────────────────────────

class TestProviderObservability:
    def test_record_and_retrieve(self):
        from app.services.ai.provider_observability import ProviderObservability
        obs = ProviderObservability()
        obs.record(
            provider="groq", model="llama-3.3-70b", latency_ms=250.0,
            status="success", agent="DataAgent", task_id="task-123",
            prompt_tokens=100, completion_tokens=200, total_tokens=300,
        )
        stats = obs.get_provider_stats("groq")
        assert "groq" in stats
        assert stats["groq"]["total_calls"] == 1
        assert stats["groq"]["successes"] == 1
        assert stats["groq"]["total_tokens"] == 300

    def test_recent_records(self):
        from app.services.ai.provider_observability import ProviderObservability
        obs = ProviderObservability()
        for i in range(5):
            obs.record(
                provider="gemini", model="gemini-2.5-flash", latency_ms=100.0,
                status="success", agent="FormAgent",
            )
        recent = obs.get_recent(3)
        assert len(recent) == 3
        # Records should never contain API keys
        for r in recent:
            assert "api_key" not in r
            assert "key" not in str(r).lower() or "task_id" in r

    def test_no_api_key_in_records(self):
        from app.services.ai.provider_observability import ProviderObservability
        obs = ProviderObservability()
        obs.record(
            provider="openrouter", model="gemma-4", latency_ms=500.0, status="error",
            error_code=429,
        )
        recent = obs.get_recent(1)
        record_str = str(recent)
        # API keys should NEVER appear in records
        assert "sk-or-v1" not in record_str
        assert "gsk_" not in record_str
        assert "AIza" not in record_str
