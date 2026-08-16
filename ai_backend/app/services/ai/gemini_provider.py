"""
app/services/ai/gemini_provider.py — Gemini AI Provider

Uses the google-generativeai SDK.
Supports: general chat, reasoning, planning, structured output, vision, long context.

is_configured() returns False gracefully if GEMINI_API_KEY is absent.
All errors map to AIException; no API keys appear in logs.
"""

from __future__ import annotations

import json
import time
import logging
from typing import Set, Optional, Any

from app.core.config import settings
from app.core.exceptions import AIException
from app.services.ai.provider import LLMProvider
from app.services.ai.provider_registry import ModelCapability
from app.services.ai.provider_health import provider_health
from app.services.ai.provider_observability import provider_observability

logger = logging.getLogger("ai_backend.gemini")

# Optional import — only activated if the SDK is installed
try:
    import google.generativeai as genai
    _SDK_AVAILABLE = True
except ImportError:
    genai = None
    _SDK_AVAILABLE = False


class GeminiProvider(LLMProvider):
    """
    Gemini provider.
    
    Model is configured via GEMINI_PRIMARY_MODEL env var.
    API key is loaded from GEMINI_API_KEY env var.
    
    Security: API key is never logged. All internal errors raise AIException.
    """
    
    PROVIDER_NAME = "gemini"
    
    _CAPABILITIES = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.REASONING,
        ModelCapability.PLANNING,
        ModelCapability.TOOL_CALLING,
        ModelCapability.STRUCTURED_OUTPUT,
        ModelCapability.VISION,
        ModelCapability.LONG_CONTEXT,
        ModelCapability.DOCUMENT_ANALYSIS,
        ModelCapability.FAST_RESPONSE,
    }

    def __init__(self):
        self._configured: Optional[bool] = None
        self._model: Optional[Any] = None

    def _api_key(self) -> str:
        return getattr(settings, "GEMINI_API_KEY", "") or ""

    def _model_name(self) -> str:
        return getattr(settings, "GEMINI_PRIMARY_MODEL", "gemini-2.5-flash")

    def is_configured(self) -> bool:
        if not _SDK_AVAILABLE:
            return False
        key = self._api_key()
        return bool(key and key.strip())

    def get_capabilities(self) -> Set[ModelCapability]:
        return self._CAPABILITIES

    def build_user_content(self, user_message: str, attachments: list = None) -> str:
        """Gemini's Python SDK takes plain strings; vision handled separately."""
        return user_message

    def _get_model(self):
        """Lazily initialize and configure the Gemini SDK model."""
        if not self.is_configured():
            raise AIException("GEMINI_API_KEY is not configured", status_code=503)
        
        api_key = self._api_key().strip().strip("'").strip('"')
        genai.configure(api_key=api_key)
        return genai.GenerativeModel(self._model_name())

    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("GeminiProvider is not configured — GEMINI_API_KEY missing", status_code=503)

        if not provider_health.is_available(self.PROVIDER_NAME):
            state = provider_health.get_state(self.PROVIDER_NAME)
            raise AIException(f"GeminiProvider unavailable: {state}", status_code=503)

        options = options or {}
        start = time.time()
        model_name = self._model_name()
        provider_health.record_request(self.PROVIDER_NAME)

        try:
            model = self._get_model()
            
            temperature = options.get("temperature", 0.1)
            max_tokens = options.get("maxTokens", options.get("max_tokens", 8192))
            
            config = genai.GenerationConfig(
                temperature=temperature,
                max_output_tokens=max_tokens,
            )
            
            # Combine system + user into a single prompt (SDK v1 style)
            full_prompt = f"{system_prompt}\n\n{user_message}" if system_prompt else user_message
            
            # Handle JSON mode
            if options.get("response_format", {}).get("type") == "json_object":
                full_prompt = f"{full_prompt}\n\nReturn ONLY a valid JSON object. No markdown, no explanation."
                config = genai.GenerationConfig(
                    temperature=temperature,
                    max_output_tokens=max_tokens,
                    response_mime_type="application/json",
                )

            response = model.generate_content(
                full_prompt,
                generation_config=config,
            )

            latency_ms = (time.time() - start) * 1000
            content = response.text

            # Token tracking (Gemini returns usage_metadata)
            usage = getattr(response, "usage_metadata", None)
            prompt_tokens = getattr(usage, "prompt_token_count", 0) if usage else 0
            completion_tokens = getattr(usage, "candidates_token_count", 0) if usage else 0
            total_tokens = prompt_tokens + completion_tokens

            provider_health.report_success(self.PROVIDER_NAME, latency_ms)
            provider_observability.record(
                provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                status="success", prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens, total_tokens=total_tokens,
            )
            return content

        except AIException:
            raise
        except Exception as e:
            latency_ms = (time.time() - start) * 1000
            err_str = str(e)
            
            # Detect quota/rate-limit from SDK error messages
            if "429" in err_str or "quota" in err_str.lower() or "rate" in err_str.lower():
                provider_health.report_rate_limited(self.PROVIDER_NAME)
                provider_observability.record(
                    provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                    status="rate_limited", error_code=429,
                )
                raise AIException("Gemini rate limit reached", status_code=429)
            
            if "timeout" in err_str.lower() or "timed out" in err_str.lower():
                provider_health.report_timeout(self.PROVIDER_NAME)
                provider_observability.record(
                    provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                    status="timeout", error_code=504,
                )
                raise AIException("Gemini request timed out", status_code=504)
            
            logger.warning(f"[GeminiProvider] Unexpected error: {type(e).__name__}: {err_str[:120]}")
            provider_health.report_failure(self.PROVIDER_NAME, err_str[:80])
            provider_observability.record(
                provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                status="error", error_code=500,
            )
            raise AIException(f"Gemini error: {type(e).__name__}", status_code=502)


# ── Singleton ─────────────────────────────────────────────────────────────────

gemini_provider = GeminiProvider()
