"""
app/services/agents/agent_registry.py — Agent Registry

Central registry mapping task types to agent implementations.
No fake agents — if capability not implemented, marked unavailable.

Usage:
  from app.services.agents.agent_registry import agent_registry
  agent = agent_registry.get_agent("data")
  agent = agent_registry.get_by_name("DataAgent")
"""

from __future__ import annotations

import logging
from typing import Dict, List, Optional, Type

from app.services.agents.base_agent import BaseAgent

logger = logging.getLogger("ai_backend.agent_registry")


class AgentRegistration:
    """Metadata + cached instance for a registered agent."""
    
    def __init__(self, agent_class: Type[BaseAgent]):
        self.agent_class = agent_class
        self._instance: Optional[BaseAgent] = None
    
    @property
    def instance(self) -> BaseAgent:
        if self._instance is None:
            self._instance = self.agent_class()
        return self._instance
    
    @property
    def name(self) -> str:
        return self.agent_class.name
    
    @property
    def version(self) -> str:
        return self.agent_class.version
    
    @property
    def task_types(self) -> List[str]:
        return self.agent_class.task_types


class AgentRegistry:
    """
    Central registry for all multi-agent system agents.
    
    Agents are registered lazily — imports happen only when the agent is first used.
    This avoids circular import issues and keeps startup fast.
    """
    
    def __init__(self):
        self._by_name: Dict[str, AgentRegistration] = {}
        self._by_task_type: Dict[str, str] = {}  # task_type → agent_name
        self._load_agents()
    
    def _load_agents(self):
        """Register all available agents."""
        # Import inline to prevent circular imports at module load time
        try:
            from app.services.agents.analytics_agent import AnalyticsAgent
            self._register(AnalyticsAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load AnalyticsAgent: {e}")
        
        try:
            from app.services.agents.form_agent import FormAgent
            self._register(FormAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load FormAgent: {e}")
        
        try:
            from app.services.agents.validation_agent import ValidationAgent
            self._register(ValidationAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load ValidationAgent: {e}")
        
        try:
            from app.services.agents.document_agent import DocumentAgent
            self._register(DocumentAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load DocumentAgent: {e}")
        
        try:
            from app.services.agents.response_agent import ResponseAgent
            self._register(ResponseAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load ResponseAgent: {e}")
        
        try:
            from app.services.agents.data_agent import DataAgent
            self._register(DataAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load DataAgent: {e}")
        
        try:
            from app.services.agents.knowledge_agent import KnowledgeAgent
            self._register(KnowledgeAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load KnowledgeAgent: {e}")
            
        try:
            from app.services.agents.autofill_agent import AutofillAgent
            self._register(AutofillAgent)
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not load AutofillAgent: {e}")

        # ── Step 8: Register all action tool definitions ──────────────────
        # Note: WorkflowAgent, ModuleActionAgent, SubmissionActionAgent,
        # NotificationActionAgent, and ProfileActionAgent are plain orchestration
        # classes (not BaseAgent subclasses). They are accessed as singletons
        # directly (e.g. from app.services.agents.workflow_agent import workflow_agent).
        # Only the ActionToolDefinitions need to be registered here.
        try:
            from app.services.actions.action_definitions import register_all_action_tools
            register_all_action_tools()
            logger.info("[AgentRegistry] Action tool definitions registered.")
        except Exception as e:
            logger.warning(f"[AgentRegistry] Could not register action tools: {e}")

        logger.info(f"[AgentRegistry] Loaded {len(self._by_name)} agents: {list(self._by_name.keys())}")

    def _register(self, agent_class: Type[BaseAgent]):
        name = agent_class.name
        reg = AgentRegistration(agent_class)
        self._by_name[name] = reg
        for task_type in agent_class.task_types:
            self._by_task_type[task_type] = name
        logger.debug(f"[AgentRegistry] Registered: {name} v{agent_class.version} → task_types={agent_class.task_types}")
    
    def get_by_name(self, name: str) -> Optional[BaseAgent]:
        """Get agent instance by agent name."""
        reg = self._by_name.get(name)
        if reg is None:
            logger.warning(f"[AgentRegistry] Agent '{name}' not found")
            return None
        return reg.instance
    
    def get_agent(self, task_type: str) -> Optional[BaseAgent]:
        """Get agent instance by task type."""
        agent_name = self._by_task_type.get(task_type)
        if agent_name is None:
            logger.warning(f"[AgentRegistry] No agent registered for task_type='{task_type}'")
            return None
        return self._by_name[agent_name].instance
    
    def list_agents(self) -> List[Dict]:
        """List all registered agents with their metadata."""
        return [
            {
                "name": reg.name,
                "version": reg.version,
                "task_types": reg.task_types,
            }
            for reg in self._by_name.values()
        ]
    
    def list_task_types(self) -> List[str]:
        return list(self._by_task_type.keys())


# ── Singleton ─────────────────────────────────────────────────────────────────

agent_registry = AgentRegistry()
