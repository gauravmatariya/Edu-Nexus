import time
import logging
from app.core.config import settings
from app.core.exceptions import AIException
from app.services.ai.provider import LLMProvider
from app.services.ai.groq import GroqProvider
from app.services.ai.openrouter import OpenRouterProvider

logger = logging.getLogger("ai_backend.ai_manager")

class AIProviderManager(LLMProvider):
    """
    Centralized AI Provider Manager.
    Implements a primary/fallback architecture:
      - Primary: Groq (ultra-fast inference)
      - Fallback: OpenRouter (robust secondary provider)
    Handles circuit breaking and health status.
    """

    def __init__(self):
        self.groq = GroqProvider()
        self.openrouter = OpenRouterProvider()
        
        # Simple health tracking for Groq
        self._groq_blacklisted_until = 0
        self._groq_cooldown_seconds = 60 # 1 minute cooldown

    async def close(self):
        await self.groq.close()
        await self.openrouter.close()

    def is_configured(self) -> bool:
        """Returns True if at least one provider is configured."""
        return self.groq.is_configured() or self.openrouter.is_configured()

    def _is_groq_healthy(self) -> bool:
        if not self.groq.is_configured():
            return False
        
        if time.time() < self._groq_blacklisted_until:
            return False
            
        return True

    def _blacklist_groq(self):
        self._groq_blacklisted_until = time.time() + self._groq_cooldown_seconds
        logger.warning(f"AI Provider Manager: Groq blacklisted for {self._groq_cooldown_seconds}s")

    def build_user_content(self, user_message: str, attachments: list = None) -> list | str:
        # Provide a default format, though the underlying providers reconstruct it anyway
        return user_message

    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        """
        Executes a chat completion request using the primary provider (Groq).
        If Groq is unhealthy, unavailable, or fails, automatically falls back to OpenRouter.
        """
        if not self.is_configured():
            raise AIException("No AI providers configured (neither Groq nor OpenRouter).", status_code=503)

        options = options or {}
        
        # Try Groq if healthy
        if self._is_groq_healthy():
            try:
                # Add attachment handling check: if multimodal is requested and Groq doesn't fully support it,
                # we could preemptively route to OpenRouter. But for now, we try Groq first.
                response = await self.groq.chat_completion(system_prompt, user_message, options)
                return response
            except Exception as e:
                logger.warning(f"AI Provider Manager: Groq failed ({str(e)}). Falling back to OpenRouter.")
                # Mark Groq as temporarily unhealthy on unexpected failures or 5xx/429
                if isinstance(e, AIException) and e.status_code in (401, 403):
                    # Configuration issues (auth/access) -> blacklist for longer or handle separately
                    self._blacklist_groq()
                else:
                    self._blacklist_groq()
        else:
            if self.groq.is_configured():
                logger.info("AI Provider Manager: Groq is cooling down. Routing directly to OpenRouter.")
            else:
                logger.debug("AI Provider Manager: Groq not configured. Routing directly to OpenRouter.")

        # Fallback to OpenRouter
        if self.openrouter.is_configured():
            try:
                response = await self.openrouter.chat_completion(system_prompt, user_message, options)
                return response
            except Exception as e:
                logger.error(f"AI Provider Manager: OpenRouter also failed ({str(e)}).")
                raise
        else:
            raise AIException("Primary provider (Groq) failed and fallback (OpenRouter) is not configured.", status_code=503)

    def get_status(self) -> dict:
        """Returns the health status of all providers."""
        groq_configured = self.groq.is_configured()
        openrouter_configured = self.openrouter.is_configured()
        
        return {
            "configured": groq_configured or openrouter_configured,
            "providers": {
                "groq": {
                    "configured": groq_configured,
                    "healthy": self._is_groq_healthy() if groq_configured else False,
                    "base_url": settings.GROQ_BASE_URL,
                    "default_model": settings.GROQ_DEFAULT_MODEL,
                },
                "openrouter": {
                    "configured": openrouter_configured,
                    "healthy": openrouter_configured, # OpenRouter has its own internal health tracker
                    "base_url": settings.OPENROUTER_BASE_URL,
                }
            },
            "primary": "groq" if groq_configured else "openrouter" if openrouter_configured else "none"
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
