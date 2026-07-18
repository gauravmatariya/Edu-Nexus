import httpx
import json
import base64
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
from app.core.config import settings
from app.core.exceptions import AIException
from app.core.logging import get_logger

logger = get_logger("ai_backend.openrouter")

_http_client: httpx.AsyncClient = None

def get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None:
        timeout = httpx.Timeout(settings.OPENAI_TIMEOUT_MS / 1000.0)
        limits = httpx.Limits(max_keepalive_connections=20, max_connections=100)
        _http_client = httpx.AsyncClient(timeout=timeout, limits=limits)
    return _http_client

def is_configured() -> bool:
    """
    Check if the OpenRouter API key is configured.
    
    Returns:
        bool: True if configured, False otherwise.
    """
    key = settings.OPENROUTER_API_KEY
    return bool(key and key.startswith("sk-or-"))

def build_user_content(user_message: str, attachments: list = None) -> list | str:
    """
    Construct the user message payload with optional multimodal attachments.
    
    Args:
        user_message (str): The primary text message.
        attachments (list, optional): List of attachment dictionaries containing base64 data.
        
    Returns:
        list | str: Either a raw string or a structured content array.
    """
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
async def chat_completion(system_prompt: str, user_message: str, options: dict = None) -> str:
    """
    Execute a chat completion request to OpenRouter with automatic failover and retries.
    
    Args:
        system_prompt (str): The system prompt defining behavior.
        user_message (str): The user input message.
        options (dict, optional): Additional options like temperature or attachments.
        
    Raises:
        AIException: If authentication fails or all models fail.
        
    Returns:
        str: The AI's response text.
    """
    if not is_configured():
        raise AIException("OPENROUTER_API_KEY is not configured", status_code=503)
        
    options = options or {}
    primary_model = settings.AI_MODEL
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
        {"role": "user", "content": build_user_content(user_message, options.get("attachments", []))}
    ]

    last_error = None
    client = get_http_client()
    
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
                if data.get("choices") and len(data["choices"]) > 0:
                    return data["choices"][0]["message"]["content"]
            
            text = response.text
            logger.error(f"OpenRouter API error {response.status_code}: {text}")
            if response.status_code == 401:
                raise AIException("AI service authentication failed. Check API key.", status_code=401)
            raise AIException(f"OpenRouter API error {response.status_code}")
        except Exception as e:
            last_error = e
            logger.warning(f"Model {model} failed: {str(e)}")
            # Continue to next model fallback
    
    if last_error:
        raise last_error
    raise AIException("Failed to get response from any model", status_code=502)
