import httpx
import json
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
from app.core.config import settings
from app.core.exceptions import AIException
from app.core.logger import logging
from app.services.ai.provider import LLMProvider

logger = logging.getLogger("ai_backend.openrouter")

class OpenRouterProvider(LLMProvider):
    def __init__(self):
        self._http_client = None

    def get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None:
            timeout = httpx.Timeout(settings.OPENAI_TIMEOUT_MS / 1000.0)
            limits = httpx.Limits(max_keepalive_connections=20, max_connections=100)
            self._http_client = httpx.AsyncClient(timeout=timeout, limits=limits)
        return self._http_client

    def is_configured(self) -> bool:
        key = settings.OPENROUTER_API_KEY
        return bool(key and key.startswith("sk-or-"))

    def build_user_content(self, user_message: str, attachments: list = None) -> list | str:
        if not attachments:
            return user_message

        content = [{"type": "text", "text": user_message}]
        for att in attachments:
            if "data" not in att:
                continue
            data_b64 = att["data"]
            data_url = f"data:{att.get('mimeType', 'application/octet-stream')};base64,{data_b64}"
            
            if att.get("kind") == "image":
                content.append({
                    "type": "image_url",
                    "image_url": {"url": data_url}
                })
            elif att.get("kind") == "pdf":
                content.append({
                    "type": "file",
                    "file": {
                        "filename": att.get("fileName", "document.pdf"),
                        "file_data": data_url
                    }
                })
        return content

    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=2, max=10),
        retry=retry_if_exception_type((httpx.RequestError, AIException))
    )
    async def chat_completion(self, system_prompt: str, user_message: str, options: dict = None) -> str:
        if not self.is_configured():
            raise AIException("OPENROUTER_API_KEY is not configured", status_code=503)
            
        options = options or {}
        primary_model = settings.DEFAULT_MODEL
        fallbacks_str = settings.AI_MODEL_FALLBACKS
        fallbacks = [s.strip() for s in fallbacks_str.split(",") if s.strip()]
        
        models_to_try = [primary_model]
        for m in fallbacks:
            if m != primary_model and m not in models_to_try:
                models_to_try.append(m)

        headers = {
            "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
            "HTTP-Referer": settings.FRONTEND_URL,
            "X-Title": settings.PROJECT_NAME,
            "Content-Type": "application/json"
        }
        
        url = f"{settings.OPENROUTER_BASE_URL}/chat/completions"
        
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": self.build_user_content(user_message, options.get("attachments", []))}
        ]

        last_error = None
        client = self.get_http_client()
        
        for model in models_to_try:
            payload = {
                "model": model,
                "messages": messages,
                "temperature": options.get("temperature", 0.1),
                "max_tokens": options.get("maxTokens", 16384)
            }
            if "response_format" in options:
                payload["response_format"] = options["response_format"]
                
            try:
                response = await client.post(url, headers=headers, json=payload)
                
                if response.status_code == 200:
                    data = response.json()
                    
                    # Log token usage explicitly
                    usage = data.get("usage", {})
                    if usage:
                        logger.info(
                            f"OpenRouter Token Usage - Prompt: {usage.get('prompt_tokens', 0)}, "
                            f"Completion: {usage.get('completion_tokens', 0)}, "
                            f"Total: {usage.get('total_tokens', 0)}"
                        )
                        
                    if data.get("choices") and len(data["choices"]) > 0:
                        return data["choices"][0]["message"]["content"]
                
                # Standardized Error Mapping
                text = response.text
                logger.error(f"OpenRouter API error {response.status_code}: {text}")
                
                if response.status_code == 401:
                    raise AIException("AI service authentication failed (401). Check API key.", status_code=401)
                elif response.status_code == 403:
                    raise AIException("AI service forbidden (403). Check account balance or permissions.", status_code=403)
                elif response.status_code == 404:
                    raise AIException(f"AI Model '{model}' not found (404).", status_code=404)
                elif response.status_code == 408:
                    raise AIException("AI service request timeout (408).", status_code=408)
                elif response.status_code == 413:
                    raise AIException("Payload too large for AI service (413).", status_code=413)
                elif response.status_code == 422:
                    raise AIException("Unprocessable Entity (422). Prompt format may be invalid.", status_code=422)
                elif response.status_code == 429:
                    raise AIException("AI service rate limit exceeded (429).", status_code=429)
                elif response.status_code >= 500:
                    raise AIException(f"AI service internal error ({response.status_code}).", status_code=502)
                else:
                    raise AIException(f"OpenRouter API error {response.status_code}")
                    
            except httpx.TimeoutException:
                last_error = AIException("AI service request timed out during network call.", status_code=504)
                logger.warning(f"Model {model} network timeout")
            except Exception as e:
                last_error = e if isinstance(e, AIException) else AIException(f"Unexpected error: {str(e)}", status_code=500)
                logger.warning(f"Model {model} failed: {str(e)}")
                # Continue to next model fallback
        
        if last_error:
            raise last_error
        raise AIException("Failed to get response from any model", status_code=502)

# Singleton export
openrouter = OpenRouterProvider()

async def chat_completion(system_prompt: str, user_message: str, options: dict = None) -> str:
    """Wrapper function to maintain backward compatibility with any existing imports."""
    return await openrouter.chat_completion(system_prompt, user_message, options)
