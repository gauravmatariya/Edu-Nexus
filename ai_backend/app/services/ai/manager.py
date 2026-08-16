import time
import logging
from app.core.config import settings
from app.core.exceptions import AIException
from app.services.ai.provider import LLMProvider
from app.services.ai.groq import GroqProvider
from app.services.ai.openrouter import OpenRouterProvider
from app.services.ai.local import LocalProvider

logger = logging.getLogger("ai_backend.ai_manager")

class AIProviderManager(LLMProvider):
    """
    Centralized AI Provider Manager.
    Implements a deterministic primary/fallback architecture:
      - Primary: LocalProvider (on-premise)
      - Secondary: Groq (ultra-fast inference)
      - Tertiary: OpenRouter (robust fallback)
    """

    def __init__(self):
        self.local = LocalProvider()
        self.groq = GroqProvider()
        self.openrouter = OpenRouterProvider()
        
        self._groq_blacklisted_until = 0
        self._groq_cooldown_seconds = 60

    async def close(self):
        await self.local.close()
        await self.groq.close()
        await self.openrouter.close()

    def is_configured(self) -> bool:
        return self.local.is_configured() or self.groq.is_configured() or self.openrouter.is_configured()

    def get_capabilities(self):
        """Step 6: Return combined capabilities of all configured providers."""
        try:
            from app.services.ai.provider_registry import ModelCapability
            return {
                ModelCapability.GENERAL_CHAT, ModelCapability.REASONING, ModelCapability.PLANNING,
                ModelCapability.TOOL_CALLING, ModelCapability.STRUCTURED_OUTPUT,
                ModelCapability.FAST_RESPONSE, ModelCapability.CODING,
                ModelCapability.VISION, ModelCapability.LONG_CONTEXT,
            }
        except ImportError:
            return set()

    def build_user_content(self, user_message: str, attachments: list = None) -> str:
        return user_message

    def _is_groq_healthy(self) -> bool:
        if not self.groq.is_configured(): return False
        return time.time() > self._groq_blacklisted_until

    def _blacklist_groq(self):
        self._groq_blacklisted_until = time.time() + self._groq_cooldown_seconds

    def build_user_content(self, user_message: str, attachments: list = None) -> list | str:
        return user_message

    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        if not self.is_configured():
            raise AIException("No AI providers configured.", status_code=503)

        options = options or {}
        
        # 1. Primary: Local
        if self.local.is_configured():
            try:
                logger.info("[ROUTING] Attempting LocalProvider...")
                return await self.local.chat_completion(system_prompt, user_message, options)
            except Exception as e:
                logger.warning(f"[ROUTING_FALLBACK] LocalProvider failed: {str(e)}")

        # 2. Secondary: Groq
        if self._is_groq_healthy():
            try:
                logger.info("[ROUTING] Attempting GroqProvider...")
                return await self.groq.chat_completion(system_prompt, user_message, options)
            except Exception as e:
                logger.warning(f"[ROUTING_FALLBACK] GroqProvider failed: {str(e)}")
                self._blacklist_groq()
        
        # 3. Tertiary: OpenRouter
        if self.openrouter.is_configured():
            try:
                logger.info("[ROUTING] Attempting OpenRouterProvider...")
                return await self.openrouter.chat_completion(system_prompt, user_message, options)
            except Exception as e:
                logger.error(f"[ROUTING_FAILED] OpenRouterProvider failed: {str(e)}")
                raise

        raise AIException("All configured AI providers failed.", status_code=503)

    def get_status(self) -> dict:
        """Returns the health status of all providers."""
        local_configured = self.local.is_configured()
        groq_configured = self.groq.is_configured()
        openrouter_configured = self.openrouter.is_configured()
        
        return {
            "configured": local_configured or groq_configured or openrouter_configured,
            "providers": {
                "local": {
                    "configured": local_configured,
                    "healthy": local_configured,
                },
                "groq": {
                    "configured": groq_configured,
                    "healthy": self._is_groq_healthy(),
                    "base_url": settings.GROQ_BASE_URL,
                    "default_model": settings.GROQ_DEFAULT_MODEL,
                },
                "openrouter": {
                    "configured": openrouter_configured,
                    "healthy": openrouter_configured, 
                    "base_url": settings.OPENROUTER_BASE_URL,
                }
            },
            "primary": "local" if local_configured else ("groq" if groq_configured else ("openrouter" if openrouter_configured else "none"))
        }

# Singleton export
ai_manager = AIProviderManager()

# Module-level helpers
def is_configured() -> bool:
    return ai_manager.is_configured()

async def chat_completion(
    system_prompt: str, user_message: str, options: dict = None
) -> str:
    return await ai_manager.chat_completion(system_prompt, user_message, options)
