import os
import httpx
import json
import base64
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type

class APIError(Exception):
    pass

def is_configured():
    key = os.getenv("OPENROUTER_API_KEY")
    return bool(key and key.startswith("sk-or-"))

def build_user_content(user_message, attachments=None):
    if not attachments:
        return user_message

    content = [{"type": "text", "text": user_message}]
    for att in attachments:
        if "data" not in att:
            continue
        # Assuming data is base64 encoded string from Node.js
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
    retry=retry_if_exception_type((httpx.RequestError, APIError))
)
async def chat_completion(system_prompt: str, user_message: str, options: dict = None) -> str:
    if not is_configured():
        raise Exception("OPENROUTER_API_KEY is not configured")
        
    options = options or {}
    primary_model = os.getenv("AI_MODEL", "google/gemini-2.0-flash-001")
    fallbacks_str = os.getenv("AI_MODEL_FALLBACK", os.getenv("AI_MODEL_FALLBACKS", ""))
    fallbacks = [s.strip() for s in fallbacks_str.split(",") if s.strip()]
    
    models_to_try = [primary_model]
    for m in fallbacks:
        if m != primary_model and m not in models_to_try:
            models_to_try.append(m)

    headers = {
        "Authorization": f"Bearer {os.getenv('OPENROUTER_API_KEY')}",
        "HTTP-Referer": os.getenv("FRONTEND_URL", "http://localhost:3000"),
        "X-Title": "EduNexus AI Manager (Python)",
        "Content-Type": "application/json"
    }
    
    base_url = os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")
    url = f"{base_url}/chat/completions"
    
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": build_user_content(user_message, options.get("attachments", []))}
    ]
    
    timeout = httpx.Timeout(int(os.getenv("OPENAI_TIMEOUT_MS", "120000")) / 1000.0)

    last_error = None
    async with httpx.AsyncClient(timeout=timeout) as client:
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
                raise APIError(f"OpenRouter API error {response.status_code}: {text}")
            except Exception as e:
                last_error = e
                print(f"[AI/OpenRouter Python] Model {model} failed: {str(e)}")
                # If we have fallbacks, we immediately try the next model. 
                # If this is the last model, it will bubble up and Tenacity will retry.
    
    if last_error:
        raise last_error
    raise Exception("Failed to get response from any model")
