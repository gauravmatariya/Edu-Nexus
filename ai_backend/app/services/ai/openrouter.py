import httpx
import json
import time
from collections import deque
from tenacity import (
    retry,
    stop_after_attempt,
    wait_exponential,
    retry_if_exception_type,
)
from async_lru import alru_cache
from app.core.config import settings
from app.core.exceptions import AIException
from app.core.logger import logging
from app.services.ai.provider import LLMProvider
from app.services.ai.auto_model import auto_model_selector, DocumentContext

logger = logging.getLogger("ai_backend.openrouter")

# Import ModelCapability for get_capabilities() — Step 6 compatibility
try:
    from app.services.ai.provider_registry import ModelCapability as _MC
    _OPENROUTER_CAPABILITIES = {
        _MC.GENERAL_CHAT, _MC.REASONING, _MC.PLANNING, _MC.TOOL_CALLING,
        _MC.STRUCTURED_OUTPUT, _MC.VISION, _MC.LONG_CONTEXT, _MC.DOCUMENT_ANALYSIS,
        _MC.FAST_RESPONSE, _MC.CODING,
    }
except ImportError:
    _MC = None
    _OPENROUTER_CAPABILITIES = set()


class TokenUsageTracker:
    """Tracks token usage with a rolling window for analytics."""

    def __init__(self, window_size: int = 100):
        self._window_size = window_size
        self._history: deque = deque(maxlen=window_size)

    def record(
        self, prompt_tokens: int, completion_tokens: int, total_tokens: int, model: str
    ):
        self._history.append(
            {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": total_tokens,
                "model": model,
                "timestamp": time.time(),
            }
        )

    def get_stats(self) -> dict:
        if not self._history:
            return {"total_requests": 0}

        try:
            import numpy as np

            totals = [r["total_tokens"] for r in self._history]
            arr = np.array(totals)
            return {
                "total_requests": len(self._history),
                "avg_tokens": float(np.mean(arr)),
                "median_tokens": float(np.median(arr)),
                "p95_tokens": float(np.percentile(arr, 95)),
                "max_tokens": int(np.max(arr)),
                "total_tokens_used": int(np.sum(arr)),
            }
        except ImportError:
            # Fallback without numpy
            totals = [r["total_tokens"] for r in self._history]
            return {
                "total_requests": len(self._history),
                "avg_tokens": sum(totals) / len(totals) if totals else 0,
                "max_tokens": max(totals) if totals else 0,
                "total_tokens_used": sum(totals),
            }


class OpenRouterProvider(LLMProvider):
    def __init__(self):
        self._http_client = None
        self._token_tracker = TokenUsageTracker()

    def get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            timeout = httpx.Timeout(settings.OPENAI_TIMEOUT_MS / 1000.0)
            limits = httpx.Limits(max_keepalive_connections=20, max_connections=100)
            self._http_client = httpx.AsyncClient(timeout=timeout, limits=limits)
        return self._http_client

    async def close(self):
        """Gracefully close the HTTP client."""
        if self._http_client and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    def is_configured(self) -> bool:
        key = settings.OPENROUTER_API_KEY
        return bool(key and key.strip().startswith("sk-or-"))

    def get_capabilities(self):
        """Step 6: Return OpenRouter capabilities for model routing."""
        return _OPENROUTER_CAPABILITIES

    def get_token_stats(self) -> dict:
        return self._token_tracker.get_stats()

    def build_user_content(
        self, user_message: str, attachments: list = None
    ) -> list | str:
        if not attachments:
            return user_message

        content = [{"type": "text", "text": user_message}]
        for att in attachments:
            if "data" not in att:
                continue
            data_b64 = att["data"]
            data_url = f"data:{att.get('mimeType', 'application/octet-stream')};base64,{data_b64}"

            if att.get("kind") == "image":
                content.append({"type": "image_url", "image_url": {"url": data_url}})
            elif att.get("kind") == "pdf":
                content.append(
                    {
                        "type": "file",
                        "file": {
                            "filename": att.get("fileName", "document.pdf"),
                            "file_data": data_url,
                        },
                    }
                )
        return content

    @retry(
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=1, min=1, max=5),
        retry=retry_if_exception_type(httpx.RequestError),
    )
    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("OPENROUTER_API_KEY is not configured", status_code=503)

        options = options or {}
        
        # Track retries using the mutated options dictionary
        options['__retry_count'] = options.get('__retry_count', -1) + 1
        retry_count = options['__retry_count']

        # 1. Prepare Document Context for AutoModelSelector
        attachments = options.get("attachments", [])
        needs_vision = len(attachments) > 0

        doc_context = DocumentContext(
            text_length=len(user_message),
            needs_vision=needs_vision,
            needs_json_mode=options.get("response_format", {}).get("type")
            == "json_object",
        )

        # Parse fallback string to list
        fallbacks_str = settings.AI_MODEL_FALLBACKS
        configured_fallbacks = []
        if fallbacks_str:
            configured_fallbacks = [
                s.strip() for s in fallbacks_str.split(",") if s.strip()
            ]
        elif settings.AI_MODEL_FALLBACK:
            configured_fallbacks = [settings.AI_MODEL_FALLBACK]

        # 2. Get best models to try
        models_to_try = auto_model_selector.select(
            context=doc_context,
            strategy=settings.AI_MODEL_STRATEGY,
            prefer_free=settings.AI_PREFER_FREE,
            configured_default=settings.DEFAULT_MODEL,
            configured_fallbacks=configured_fallbacks,
        )

        api_key = settings.OPENROUTER_API_KEY.strip().strip("'").strip('"') if settings.OPENROUTER_API_KEY else ""
        headers = {
            "Authorization": f"Bearer {api_key}",
            "HTTP-Referer": settings.FRONTEND_URL,
            "X-Title": settings.PROJECT_NAME,
            "Content-Type": "application/json",
        }

        url = f"{settings.OPENROUTER_BASE_URL}/chat/completions"

        messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": self.build_user_content(user_message, attachments),
            },
        ]

        last_error = None
        client = self.get_http_client()

        for model in models_to_try:
            start_time = time.time()
            payload = {
                "model": model,
                "messages": messages,
                "temperature": options.get("temperature", 0.1),
                "max_tokens": options.get("maxTokens", 4096),
            }
            if "response_format" in options:
                payload["response_format"] = options["response_format"]

            try:
                logger.info(f"OpenRouter: Attempting model {model} (Retry: {retry_count})...")
                response = await client.post(url, headers=headers, json=payload)
                latency_ms = (time.time() - start_time) * 1000

                if response.status_code == 200:
                    data = response.json()

                    # Track token usage
                    usage = data.get("usage", {})
                    if usage:
                        prompt_tokens = usage.get("prompt_tokens", 0)
                        completion_tokens = usage.get("completion_tokens", 0)
                        total_tokens = usage.get("total_tokens", 0)

                        self._token_tracker.record(
                            prompt_tokens, completion_tokens, total_tokens, model
                        )
                    
                    # Structured Log
                    req_id = response.headers.get("x-request-id", "unknown")
                    diagnostic_msg = (
                        f"Provider: OpenRouter | "
                        f"Model: {model} | "
                        f"Method: POST | "
                        f"Endpoint: /chat/completions | "
                        f"Status: {response.status_code} | "
                        f"Latency: {latency_ms:.0f}ms | "
                        f"RequestID: {req_id} | "
                        f"RetryCount: {retry_count} | "
                        f"Auth: Valid | "
                        f"Reason: None"
                    )
                    logger.info(f"[STRUCTURED_LOG] {diagnostic_msg}")

                    if data.get("choices") and len(data["choices"]) > 0:
                        content = data["choices"][0]["message"]["content"]

                        # Validate response if JSON is expected
                        if (
                            options.get("response_format", {}).get("type")
                            == "json_object"
                        ):
                            try:
                                # Clean potential markdown wrappers
                                clean_text = content.strip()
                                if clean_text.startswith("```json"):
                                    clean_text = clean_text[7:]
                                elif clean_text.startswith("```"):
                                    clean_text = clean_text[3:]
                                if clean_text.endswith("```"):
                                    clean_text = clean_text[:-3]
                                clean_text = clean_text.strip()

                                parsed = json.loads(clean_text)
                                # Basic validation
                                if "modules" not in parsed:
                                    raise ValueError(
                                        "Missing 'modules' key in response"
                                    )

                                auto_model_selector.health_tracker.report_success(
                                    model, latency_ms
                                )
                                return content  # Return original, let orchestrator handle cleaning
                            except Exception as e:
                                error_msg = f"Failed to parse JSON response from {model}: {e}"
                                auto_model_selector.health_tracker.report_failure(
                                    model, error_msg
                                )
                                last_error = AIException(
                                    error_msg, status_code=500
                                )
                                continue

                        auto_model_selector.health_tracker.report_success(
                            model, latency_ms
                        )
                        return content
                else:
                    error_msg = (
                        f"OpenRouter API returned {response.status_code} for model '{model}'"
                    )
                    auto_model_selector.health_tracker.report_failure(model, error_msg)
                    logger.warning(error_msg)
                    
                    req_id = response.headers.get("x-request-id", "unknown")
                    auth_state = "Failed" if response.status_code == 401 else "Valid"
                    reason_msg = "Missing/Invalid Authentication Header (401)" if response.status_code == 401 else str(response.text)[:100]
                    
                    diagnostic_msg = (
                        f"Provider: OpenRouter | "
                        f"Model: {model} | "
                        f"Method: POST | "
                        f"Endpoint: /chat/completions | "
                        f"Status: {response.status_code} | "
                        f"Latency: {latency_ms:.0f}ms | "
                        f"RequestID: {req_id} | "
                        f"RetryCount: {retry_count} | "
                        f"Auth: {auth_state} | "
                        f"Reason: {reason_msg}"
                    )
                    logger.error(f"[STRUCTURED_LOG] {diagnostic_msg}")

                # Fatal errors that won't be fixed by trying another model
                if response.status_code == 401:
                    raise AIException(
                        diagnostic_msg,
                        status_code=401,
                    )

                # Recoverable errors — try next model in fallback chain
                if response.status_code in (402, 404, 429):
                    last_error = AIException(
                        f"Model '{model}' unavailable ({response.status_code}). Trying fallback...",
                        status_code=response.status_code,
                    )
                    continue

                if response.status_code == 403:
                    last_error = AIException(
                        "AI service forbidden (403).", status_code=403
                    )
                    continue
                elif response.status_code >= 500:
                    last_error = AIException(
                        f"AI service error ({response.status_code}).", status_code=502
                    )
                    continue
                else:
                    last_error = AIException(
                        f"OpenRouter API error {response.status_code}",
                        status_code=response.status_code,
                    )
                    continue

            except httpx.TimeoutException:
                error_msg = f"Model {model} network timeout"
                auto_model_selector.health_tracker.report_failure(model, error_msg)
                last_error = AIException(
                    "AI service request timed out.", status_code=504
                )
                logger.warning(error_msg)
            except AIException:
                raise  # Don't wrap AIExceptions
            except Exception as e:
                error_msg = f"Unexpected error with model {model}: {str(e)}"
                auto_model_selector.health_tracker.report_failure(model, error_msg)
                last_error = AIException(f"Unexpected error: {str(e)}", status_code=500)
                logger.warning(error_msg)

        if last_error:
            raise last_error
        raise AIException(
            "Failed to get response from any model after trying all fallbacks.",
            status_code=502,
        )


# Singleton export
openrouter = OpenRouterProvider()


def is_configured() -> bool:
    """Module-level helper for status route and external checks."""
    return openrouter.is_configured()


async def chat_completion(
    system_prompt: str, user_message: str, options: dict = None
) -> str:
    """Wrapper function to maintain backward compatibility with any existing imports."""
    return await openrouter.chat_completion(system_prompt, user_message, options)
