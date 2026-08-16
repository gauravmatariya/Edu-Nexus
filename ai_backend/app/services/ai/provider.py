from abc import ABC, abstractmethod
from typing import Set, Dict, Any, List, Optional
from app.services.ai.provider_registry import ModelCapability

class LLMProvider(ABC):
    """Abstract base class for all LLM Provider integrations."""

    @abstractmethod
    async def chat_completion(
        self, system_prompt: str, user_message: str, options: dict = None
    ) -> str:
        """
        Execute a chat completion request to the provider.

        Args:
            system_prompt (str): The system prompt defining behavior.
            user_message (str): The user input message.
            options (dict, optional): Additional options like temperature or max_tokens.

        Returns:
            str: The LLM response string.
        """
        pass

    @abstractmethod
    def build_user_content(
        self, user_message: str, attachments: list = None
    ) -> list | str:
        """
        Constructs the appropriate payload format (e.g., multimodal arrays vs raw strings).
        """
        pass

    @abstractmethod
    def get_capabilities(self) -> Set[ModelCapability]:
        """Return the capabilities supported by this provider."""
        pass
        
    @abstractmethod
    def is_configured(self) -> bool:
        """Check if the provider is fully configured (e.g., API keys present)."""
        pass
        
    async def generate_structured(
        self, system_prompt: str, user_message: str, schema: Any, options: dict = None
    ) -> str:
        """
        Default structured generation fallback (just appends instruction to prompt).
        Providers should override this if they support native structured output.
        """
        prompt = f"{system_prompt}\n\nYou MUST return your response as a valid JSON object matching this schema:\n{schema}"
        opts = options or {}
        if self.supports_structured_output():
            opts["response_format"] = {"type": "json_object"}
            
        return await self.chat_completion(prompt, user_message, opts)
        
    def supports_tools(self) -> bool:
        return ModelCapability.TOOL_CALLING in self.get_capabilities()
        
    def supports_structured_output(self) -> bool:
        return ModelCapability.STRUCTURED_OUTPUT in self.get_capabilities()
        
    def supports_reasoning(self) -> bool:
        return ModelCapability.REASONING in self.get_capabilities()
        
    def supports_vision(self) -> bool:
        return ModelCapability.VISION in self.get_capabilities()
        
    def supports_embeddings(self) -> bool:
        return ModelCapability.EMBEDDINGS in self.get_capabilities()
