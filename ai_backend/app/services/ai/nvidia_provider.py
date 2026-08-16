"""
app/services/ai/nvidia_provider.py — NVIDIA AI Provider

Uses the OpenAI-compatible NVIDIA API endpoint.
Supports: general chat, reasoning, planning, tool calling, structured output, embeddings.

is_configured() returns False gracefully if NVIDIA_API_KEY is absent.
"""

from __future__ import annotations

import json
import time
import logging
from typing import Set, Optional, List, Any

import httpx

from app.core.config import settings
from app.core.exceptions import AIException
from app.services.ai.provider import LLMProvider
from app.services.ai.provider_registry import ModelCapability
from app.services.ai.provider_health import provider_health
from app.services.ai.provider_observability import provider_observability

logger = logging.getLogger("ai_backend.nvidia")

NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"


class NvidiaProvider(LLMProvider):
    """
    NVIDIA provider via OpenAI-compatible REST API.
    
    Model: NVIDIA_PRIMARY_MODEL env var (default: nvidia/llama-3.1-nemotron-ultra-253b-v1)
    API key: NVIDIA_API_KEY env var (never logged)
    """
    
    PROVIDER_NAME = "nvidia"
    
    _CAPABILITIES = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.REASONING,
        ModelCapability.PLANNING,
        ModelCapability.TOOL_CALLING,
        ModelCapability.STRUCTURED_OUTPUT,
        ModelCapability.CODING,
    }

    def __init__(self):
        self._http_client: Optional[httpx.AsyncClient] = None

    def _api_key(self) -> str:
        return getattr(settings, "NVIDIA_API_KEY", "") or ""

    def _model_name(self) -> str:
        return getattr(settings, "NVIDIA_PRIMARY_MODEL", "nvidia/llama-3.1-nemotron-ultra-253b-v1")

    def is_configured(self) -> bool:
        key = self._api_key()
        return bool(key and key.strip())

    def get_capabilities(self) -> Set[ModelCapability]:
        return self._CAPABILITIES

    def build_user_content(self, user_message: str, attachments: list = None) -> str:
        return user_message

    def _get_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(120.0),
                limits=httpx.Limits(max_keepalive_connections=10, max_connections=50),
            )
        return self._http_client

    async def close(self):
        if self._http_client and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("NvidiaProvider is not configured — NVIDIA_API_KEY missing", status_code=503)

        if not provider_health.is_available(self.PROVIDER_NAME):
            state = provider_health.get_state(self.PROVIDER_NAME)
            raise AIException(f"NvidiaProvider unavailable: {state}", status_code=503)

        options = options or {}
        model_name = self._model_name()
        start = time.time()
        provider_health.record_request(self.PROVIDER_NAME)

        api_key = self._api_key().strip().strip("'").strip('"')
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ]
        payload: dict = {
            "model": model_name,
            "messages": messages,
            "temperature": options.get("temperature", 0.1),
            "max_tokens": options.get("maxTokens", options.get("max_tokens", 8192)),
        }
        if options.get("response_format", {}).get("type") == "json_object":
            payload["response_format"] = {"type": "json_object"}

        url = f"{NVIDIA_BASE_URL}/chat/completions"
        client = self._get_client()

        try:
            response = await client.post(url, headers=headers, json=payload)
            latency_ms = (time.time() - start) * 1000

            if response.status_code == 200:
                data = response.json()
                usage = data.get("usage", {})
                prompt_tokens = usage.get("prompt_tokens", 0)
                completion_tokens = usage.get("completion_tokens", 0)
                total_tokens = usage.get("total_tokens", 0)
                content = data["choices"][0]["message"]["content"]

                provider_health.report_success(self.PROVIDER_NAME, latency_ms)
                provider_observability.record(
                    provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                    status="success", prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens, total_tokens=total_tokens,
                )
                return content

            elif response.status_code == 429:
                retry_after = float(response.headers.get("retry-after", 60))
                provider_health.report_rate_limited(self.PROVIDER_NAME, retry_after)
                provider_observability.record(
                    provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                    status="rate_limited", error_code=429,
                )
                raise AIException("NVIDIA rate limit reached", status_code=429)

            elif response.status_code == 401:
                provider_health.mark_disabled(self.PROVIDER_NAME)
                raise AIException("NVIDIA authentication failed (401)", status_code=401)

            else:
                error_msg = f"NVIDIA API error {response.status_code}"
                provider_health.report_failure(self.PROVIDER_NAME, error_msg)
                provider_observability.record(
                    provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                    status="error", error_code=response.status_code,
                )
                raise AIException(error_msg, status_code=502)

        except AIException:
            raise
        except httpx.TimeoutException:
            latency_ms = (time.time() - start) * 1000
            provider_health.report_timeout(self.PROVIDER_NAME)
            provider_observability.record(
                provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                status="timeout", error_code=504,
            )
            raise AIException("NVIDIA request timed out", status_code=504)
        except Exception as e:
            latency_ms = (time.time() - start) * 1000
            logger.warning(f"[NvidiaProvider] Unexpected error: {type(e).__name__}: {str(e)[:100]}")
            provider_health.report_failure(self.PROVIDER_NAME, str(e)[:80])
            provider_observability.record(
                provider=self.PROVIDER_NAME, model=model_name, latency_ms=latency_ms,
                status="error", error_code=500,
            )
            raise AIException(f"NVIDIA error: {type(e).__name__}", status_code=502)


# ── Singleton ─────────────────────────────────────────────────────────────────

nvidia_provider = NvidiaProvider()
