"""
app/services/agents/base_agent.py — Abstract Base Agent

All Step 6 agents extend BaseAgent.

Provides:
  - Budget enforcement before any operation
  - Structured logging with agent name + task_id
  - Model call helper (calls ModelRouter automatically)
  - Abstract execute() that all agents must implement
"""

from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional, Set

from app.services.agents.agent_context import (
    AgentMessage, AgentOutput, TaskContext, AgentEventType, BudgetExceededError
)
from app.services.ai.provider_registry import ModelCapability
from app.services.ai.model_router import model_router, TaskRequirement
from app.services.ai.provider_health import provider_health
from app.services.ai.provider_observability import provider_observability


class BaseAgent(ABC):
    """
    Abstract base for all EduNexus multi-agents.
    
    Subclasses must define:
      - name: str
      - version: str
      - task_types: list of str
      - required_model_capabilities: set of ModelCapability
      - execute(message, ctx) -> AgentOutput
    """
    
    name: str = "base"
    version: str = "1.0"
    task_types: List[str] = []
    required_model_capabilities: Set[ModelCapability] = {ModelCapability.GENERAL_CHAT}
    preferred_complexity: str = "moderate"    # "simple"|"moderate"|"complex"
    prefers_reasoning: bool = False
    prefers_structured_output: bool = False
    prefers_tools: bool = False

    def __init__(self):
        self.logger = logging.getLogger(f"ai_backend.agents.{self.name}")

    @abstractmethod
    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        """
        Execute the agent's task.
        
        Implementations MUST:
          - Check budget before each model/tool call
          - Return AgentOutput (never raw strings or dicts)
          - Not catch BudgetExceededError (let it propagate to TaskGraph)
          - Not access database directly (use ToolRegistry/NodeClient)
          - Not expose API keys or internal implementation in errors
        """
        ...

    async def call_model(
        self,
        system_prompt: str,
        user_message: str,
        ctx: TaskContext,
        options: Dict[str, Any] = None,
        task_type_override: str = None,
        force_structured: bool = False,
    ) -> str:
        """
        Make a model call via ModelRouter.
        
        Automatically:
          - Checks ctx.budget before calling
          - Selects the best provider for this agent's task type
          - Records the call via provider_observability
          - Updates the budget counter after the call
        """
        # 1. Budget check
        ctx.budget.consume_model_call()
        ctx.budget.consume_step()
        
        options = options or {}
        
        # 2. Build task requirement
        task_type = task_type_override or (self.task_types[0] if self.task_types else "general")
        req = TaskRequirement(
            task_type=task_type,
            complexity=self.preferred_complexity,
            requires_tools=self.prefers_tools,
            requires_structured_output=self.prefers_structured_output or force_structured,
            requires_reasoning=self.prefers_reasoning,
            latency_priority="high" if self.preferred_complexity == "simple" else "medium",
            quality_priority="high" if self.prefers_reasoning else "medium",
            agent_name=self.name,
        )
        
        # 3. Select provider chain
        provider_chain = model_router.select_with_fallbacks(req)
        if not provider_chain:
            raise RuntimeError(f"[{self.name}] No providers available for task type={task_type}")
        
        # 4. Call through fallback chain
        last_error = None
        for entry in provider_chain:
            if not provider_health.is_available(entry.provider):
                continue
            
            start = time.time()
            try:
                provider_obj = self._get_provider(entry.provider)
                if provider_obj is None or not provider_obj.is_configured():
                    continue
                
                result = await provider_obj.chat_completion(system_prompt, user_message, options)
                latency_ms = (time.time() - start) * 1000
                
                provider_observability.record(
                    provider=entry.provider,
                    model=entry.model,
                    agent=self.name,
                    task_id=ctx.task_id,
                    latency_ms=latency_ms,
                    status="success",
                )
                
                ctx.emit(AgentEventType.MODEL_CALLED, self.name, {
                    "provider": entry.provider, "model": entry.model,
                    "task_type": task_type, "latency_ms": round(latency_ms, 1),
                })
                
                return result
                
            except Exception as e:
                latency_ms = (time.time() - start) * 1000
                self.logger.warning(f"[{self.name}] Provider {entry.provider} failed: {type(e).__name__}")
                provider_observability.record(
                    provider=entry.provider, model=entry.model, agent=self.name,
                    task_id=ctx.task_id, latency_ms=latency_ms, status="error",
                    fallback_used=(entry != provider_chain[0]),
                )
                last_error = e
                continue
        
        raise RuntimeError(
            f"[{self.name}] All providers failed for task_type={task_type}. "
            f"Last error: {last_error}"
        )

    def _get_provider(self, provider_name: str):
        """Lazily resolve provider by name. Returns None if not configured."""
        try:
            if provider_name == "gemini":
                from app.services.ai.gemini_provider import gemini_provider
                return gemini_provider
            elif provider_name == "groq":
                from app.services.ai.groq import groq
                return groq
            elif provider_name == "nvidia":
                from app.services.ai.nvidia_provider import nvidia_provider
                return nvidia_provider
            elif provider_name == "deepseek":
                from app.services.ai.deepseek_provider import deepseek_provider
                return deepseek_provider
            elif provider_name == "openrouter":
                from app.services.ai.openrouter import openrouter
                return openrouter
        except ImportError as e:
            self.logger.warning(f"[{self.name}] Could not import provider {provider_name}: {e}")
        return None

    def log(self, msg: str, level: str = "info"):
        getattr(self.logger, level)(f"[{self.name}] {msg}")
