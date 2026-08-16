import os
from enum import Enum
from dataclasses import dataclass, field
from typing import Dict, List, Set, Optional

from app.core.config import settings

class ModelCapability(str, Enum):
    GENERAL_CHAT = "general_chat"
    REASONING = "reasoning"
    PLANNING = "planning"
    TOOL_CALLING = "tool_calling"
    STRUCTURED_OUTPUT = "structured_output"
    CODING = "coding"
    LONG_CONTEXT = "long_context"
    VISION = "vision"
    DOCUMENT_ANALYSIS = "document_analysis"
    FAST_RESPONSE = "fast_response"
    EMBEDDINGS = "embeddings"

class CostClass(str, Enum):
    FREE = "free"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"

class LatencyClass(str, Enum):
    VERY_FAST = "very_fast"
    FAST = "fast"
    MEDIUM = "medium"
    SLOW = "slow"

@dataclass
class ProviderEntry:
    provider: str
    model: str
    capabilities: Set[ModelCapability]
    priority: int
    cost_class: CostClass
    latency_class: LatencyClass
    enabled: bool = True
    fallback_priority: int = 99
    
    @property
    def id(self) -> str:
        return f"{self.provider}:{self.model}"

class ProviderRegistry:
    """Central registry of all available AI providers and models."""
    
    def __init__(self):
        self._entries: Dict[str, ProviderEntry] = {}
        self._load_registry()

    def _load_registry(self):
        # 1. Gemini
        gemini_key = settings.GEMINI_API_KEY if hasattr(settings, "GEMINI_API_KEY") else os.environ.get("GEMINI_API_KEY")
        gemini_model = settings.GEMINI_PRIMARY_MODEL if hasattr(settings, "GEMINI_PRIMARY_MODEL") else os.environ.get("GEMINI_PRIMARY_MODEL", "gemini-2.5-flash")
        if gemini_key:
            self.register(ProviderEntry(
                provider="gemini",
                model=gemini_model,
                capabilities={
                    ModelCapability.GENERAL_CHAT, ModelCapability.REASONING, ModelCapability.PLANNING,
                    ModelCapability.TOOL_CALLING, ModelCapability.STRUCTURED_OUTPUT, ModelCapability.VISION,
                    ModelCapability.LONG_CONTEXT, ModelCapability.DOCUMENT_ANALYSIS, ModelCapability.FAST_RESPONSE
                },
                priority=1,
                cost_class=CostClass.FREE,  # Currently treating flash as free tier
                latency_class=LatencyClass.VERY_FAST,
                fallback_priority=2
            ))

        # 2. NVIDIA
        nvidia_key = settings.NVIDIA_API_KEY if hasattr(settings, "NVIDIA_API_KEY") else os.environ.get("NVIDIA_API_KEY")
        nvidia_model = settings.NVIDIA_PRIMARY_MODEL if hasattr(settings, "NVIDIA_PRIMARY_MODEL") else os.environ.get("NVIDIA_PRIMARY_MODEL", "nvidia/llama-3.1-nemotron-ultra-253b-v1")
        if nvidia_key:
            self.register(ProviderEntry(
                provider="nvidia",
                model=nvidia_model,
                capabilities={
                    ModelCapability.GENERAL_CHAT, ModelCapability.REASONING, ModelCapability.PLANNING,
                    ModelCapability.TOOL_CALLING, ModelCapability.STRUCTURED_OUTPUT, ModelCapability.CODING
                },
                priority=2,
                cost_class=CostClass.FREE,
                latency_class=LatencyClass.FAST,
                fallback_priority=3
            ))

        # 3. DeepSeek
        deepseek_key = settings.DEEPSEEK_API_KEY if hasattr(settings, "DEEPSEEK_API_KEY") else os.environ.get("DEEPSEEK_API_KEY")
        deepseek_model = settings.DEEPSEEK_PRIMARY_MODEL if hasattr(settings, "DEEPSEEK_PRIMARY_MODEL") else os.environ.get("DEEPSEEK_PRIMARY_MODEL", "deepseek-chat")
        if deepseek_key:
            self.register(ProviderEntry(
                provider="deepseek",
                model=deepseek_model,
                capabilities={
                    ModelCapability.GENERAL_CHAT, ModelCapability.REASONING, ModelCapability.CODING,
                    ModelCapability.TOOL_CALLING, ModelCapability.STRUCTURED_OUTPUT
                },
                priority=3,
                cost_class=CostClass.LOW,
                latency_class=LatencyClass.FAST,
                fallback_priority=4
            ))

        # 4. Groq (Primary fast model)
        groq_key = settings.GROQ_API_KEY if hasattr(settings, "GROQ_API_KEY") else os.environ.get("GROQ_API_KEY")
        groq_model = settings.GROQ_DEFAULT_MODEL if hasattr(settings, "GROQ_DEFAULT_MODEL") else os.environ.get("GROQ_DEFAULT_MODEL", "llama-3.3-70b-versatile")
        if groq_key:
            self.register(ProviderEntry(
                provider="groq",
                model=groq_model,
                capabilities={
                    ModelCapability.GENERAL_CHAT, ModelCapability.FAST_RESPONSE,
                    ModelCapability.TOOL_CALLING, ModelCapability.STRUCTURED_OUTPUT
                },
                priority=1,
                cost_class=CostClass.FREE,
                latency_class=LatencyClass.VERY_FAST,
                fallback_priority=1
            ))

        # 5. OpenRouter (Overflow/Fallback)
        or_key = settings.OPENROUTER_API_KEY if hasattr(settings, "OPENROUTER_API_KEY") else os.environ.get("OPENROUTER_API_KEY")
        or_model = settings.AI_MODEL if hasattr(settings, "AI_MODEL") else os.environ.get("AI_MODEL", "google/gemma-4-31b-it:free")
        if or_key:
            self.register(ProviderEntry(
                provider="openrouter",
                model=or_model,
                capabilities={
                    ModelCapability.GENERAL_CHAT, ModelCapability.STRUCTURED_OUTPUT
                },
                priority=5,
                cost_class=CostClass.FREE,
                latency_class=LatencyClass.MEDIUM,
                fallback_priority=5
            ))

    def register(self, entry: ProviderEntry):
        self._entries[entry.id] = entry

    def get_all(self) -> List[ProviderEntry]:
        return list(self._entries.values())

    def get_by_provider(self, provider: str) -> List[ProviderEntry]:
        return [e for e in self._entries.values() if e.provider == provider]

    def get_by_capability(self, capability: ModelCapability) -> List[ProviderEntry]:
        return [e for e in self._entries.values() if capability in e.capabilities]

provider_registry = ProviderRegistry()
