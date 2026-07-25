from abc import ABC, abstractmethod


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
