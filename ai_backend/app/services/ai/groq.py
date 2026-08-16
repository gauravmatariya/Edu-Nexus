import httpx
import json
import time
from tenacity import (
    retry,
    stop_after_attempt,
    wait_exponential,
    retry_if_exception_type,
)
from app.core.config import settings
from app.core.exceptions import AIException
from app.core.logger import logging
from app.services.ai.provider import LLMProvider

logger = logging.getLogger("ai_backend.groq")

# Step 6: ModelCapability for get_capabilities()
try:
    from app.services.ai.provider_registry import ModelCapability as _MC
    _GROQ_CAPABILITIES = {
        _MC.GENERAL_CHAT, _MC.REASONING, _MC.PLANNING, _MC.TOOL_CALLING,
        _MC.STRUCTURED_OUTPUT, _MC.FAST_RESPONSE, _MC.CODING,
    }
except ImportError:
    _GROQ_CAPABILITIES = set()


class GroqProvider(LLMProvider):
    """
    Groq implementation of LLMProvider for ultra-fast, primary inference.
    """

    def __init__(self):
        self._http_client = None

    def get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            # Groq is fast, so we can use a slightly shorter timeout if desired,
            # but we'll stick to the configured timeout for safety.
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
        key = settings.GROQ_API_KEY
        return bool(key and key.startswith("gsk_"))

    def get_capabilities(self):
        """Step 6: Return Groq capabilities for model routing."""
        return _GROQ_CAPABILITIES

    def build_user_content(
        self, user_message: str, attachments: list = None
    ) -> list | str:
        # Groq currently does not support full multimodal vision via the same OpenAI endpoint for all models,
        # but we build the payload strictly following OpenAI format. If attachments are provided, 
        # we format them. Note: Llama-3 vision models might be needed on Groq for true multimodal.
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
                # Most standard Groq endpoints don't accept raw PDF files directly yet.
                # However, this matches the provider interface.
                pass
        return content

    @retry(
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=1, min=1, max=3),
        retry=retry_if_exception_type(httpx.RequestError),
    )
    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("GROQ_API_KEY is not configured", status_code=503)

        options = options or {}
        
        # Track retries using the mutated options dictionary
        options['__retry_count'] = options.get('__retry_count', -1) + 1
        retry_count = options['__retry_count']
        
        api_key = settings.GROQ_API_KEY.strip().strip("'").strip('"') if settings.GROQ_API_KEY else ""
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

        url = f"{settings.GROQ_BASE_URL}/chat/completions"

        messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": self.build_user_content(user_message, options.get("attachments", [])),
            },
        ]

        model = settings.GROQ_DEFAULT_MODEL
        payload = {
            "model": model,
            "messages": messages,
            "temperature": options.get("temperature", 0.1),
            "max_tokens": options.get("maxTokens", settings.OPENAI_MAX_TOKENS),
        }

        if "response_format" in options:
            payload["response_format"] = options["response_format"]

        client = self.get_http_client()
        start_time = time.time()

        try:
            logger.info(f"Groq: Attempting chat completion with model {model} (Retry: {retry_count})...")
            response = await client.post(url, headers=headers, json=payload)
            latency_ms = (time.time() - start_time) * 1000

            if response.status_code == 200:
                data = response.json()
                
                # Structured Log
                req_id = response.headers.get("x-request-id", "unknown")
                diagnostic_msg = (
                    f"Provider: Groq | "
                    f"Model: {model} | "
                    f"Method: POST | "
                    f"Endpoint: /chat/completions | "
                    f"Status: 200 | "
                    f"Latency: {latency_ms:.0f}ms | "
                    f"RequestID: {req_id} | "
                    f"RetryCount: {retry_count} | "
                    f"Auth: Valid | "
                    f"Reason: None"
                )
                logger.info(f"[STRUCTURED_LOG] {diagnostic_msg}")

                if data.get("choices") and len(data["choices"]) > 0:
                    content = data["choices"][0]["message"]["content"]

                    if options.get("response_format", {}).get("type") == "json_object":
                        try:
                            clean_text = content.strip()
                            if clean_text.startswith("```json"):
                                clean_text = clean_text[7:]
                            elif clean_text.startswith("```"):
                                clean_text = clean_text[3:]
                            if clean_text.endswith("```"):
                                clean_text = clean_text[:-3]
                            clean_text = clean_text.strip()
                            json.loads(clean_text)
                            return content
                        except (json.JSONDecodeError, ValueError) as e:
                            error_msg = f"Groq Model {model} returned invalid JSON: {str(e)}"
                            logger.warning(error_msg)
                            raise AIException(error_msg, status_code=502)

                    return content

            text = response.text
            error_msg = f"Groq Model {model} returned {response.status_code}: {text[:300]}"
            logger.warning(error_msg)

            req_id = response.headers.get("x-request-id", "unknown")
            auth_state = "Failed" if response.status_code == 401 else "Valid"
            reason_msg = "Missing/Invalid Authentication Header (401)" if response.status_code == 401 else str(response.text)[:100]
            
            diagnostic_msg = (
                f"Provider: Groq | "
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

            if response.status_code == 401:
                raise AIException(diagnostic_msg, status_code=401)
            elif response.status_code == 403:
                raise AIException("Groq access forbidden (403).", status_code=403)
            elif response.status_code == 429:
                raise AIException("Groq rate limit exceeded (429).", status_code=429)
            elif response.status_code >= 500:
                raise AIException(f"Groq server error ({response.status_code}).", status_code=502)
            else:
                raise AIException(f"Groq API error {response.status_code}", status_code=response.status_code)

        except httpx.TimeoutException:
            logger.warning(f"Groq network timeout for model {model}")
            raise AIException("Groq request timed out.", status_code=504)
        except AIException:
            raise
        except Exception as e:
            logger.warning(f"Unexpected error with Groq model {model}: {str(e)}")
            raise AIException(f"Unexpected Groq error: {str(e)}", status_code=500)
