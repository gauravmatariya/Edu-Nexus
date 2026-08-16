import httpx
import json
import time
from app.core.config import settings
from app.core.exceptions import AIException
from app.core.logger import logging
from app.services.ai.provider import LLMProvider

logger = logging.getLogger("ai_backend.local")

class LocalProvider(LLMProvider):
    """
    Local AI Provider for on-premise fallback or primary routing.
    Currently stubbed out to check for configuration and gracefully fail
    if no local inference server is running.
    """

    def __init__(self):
        self._http_client = None

    def get_http_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            timeout = httpx.Timeout(settings.OPENAI_TIMEOUT_MS / 1000.0)
            limits = httpx.Limits(max_keepalive_connections=10, max_connections=20)
            self._http_client = httpx.AsyncClient(timeout=timeout, limits=limits)
        return self._http_client

    async def close(self):
        if self._http_client and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    def is_configured(self) -> bool:
        # A Local Provider could check a LOCAL_AI_URL in settings
        # For now, we assume local AI is not active unless explicitly specified.
        return getattr(settings, "LOCAL_AI_ENABLED", False)

    def get_capabilities(self):
        """Step 6: Return capabilities for local provider."""
        try:
            from app.services.ai.provider_registry import ModelCapability
            return {ModelCapability.GENERAL_CHAT, ModelCapability.CODING}
        except ImportError:
            return set()


    def build_user_content(
        self, user_message: str, attachments: list = None
    ) -> list | str:
        return user_message

    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("Local AI is not configured or enabled.", status_code=503)
        
        # Stub logic - if it were enabled, it would hit the local endpoint here.
        # This will be replaced by actual local inference logic when available.
        raise AIException("Local AI inference not yet implemented.", status_code=501)
