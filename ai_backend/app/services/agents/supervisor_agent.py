"""
app/services/agents/supervisor_agent.py — Supervisor Agent

Central orchestrator for the multi-agent system.
Routes complex user goals through appropriate agent pipelines.

Responsibilities:
  1. Classify task complexity
  2. Build a TaskGraph for complex tasks
  3. Delegate to appropriate agents via AgentRegistry
  4. Request validation for important results
  5. Invoke ResponseAgent for final synthesis
  6. Enforce budget limits throughout
  7. Return structured multi-agent result

Security:
  - Does NOT directly execute DB operations
  - Does NOT bypass ToolRegistry security
  - Does NOT expose API keys or internal details in output
  - agent_context is passed through unchanged — never modified or elevated
"""

from __future__ import annotations

import json
import logging
import uuid
from typing import Any, Dict, List, Optional, Tuple

from app.services.agents.agent_context import (
    AgentMessage, AgentOutput, TaskContext, AgentEventType,
    BudgetExceededError, make_task_context
)
from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_registry import agent_registry
from app.services.agents.task_graph import TaskGraph, TaskNode
from app.services.ai.provider_registry import ModelCapability
from app.services.ai.model_router import model_router, TaskRequirement
from app.services.verification import (
    response_grounding_gate,
    checkpoint_manager,
    VerificationEvidence,
    VerificationResult,
    TaskFinalStatus
)

logger = logging.getLogger("ai_backend.agents.supervisor")


# ── Complexity Classifier ─────────────────────────────────────────────────────

def _classify_complexity(user_goal: str) -> Tuple[str, List[str]]:
    """
    Classify task complexity without an LLM call.
    Returns (complexity, required_task_types).
    
    Keyword-based classification — deterministic, no API cost.
    """
    goal_lower = user_goal.lower()
    
    # Indicators of complex multi-step tasks
    multi_step_keywords = [
        "complete", "fill", "populate", "identify missing", "missing information",
        "calculate", "calculations", "analyze", "analysis", "research form",
        "multiple", "all faculty", "each", "every", "compare", "validate",
        "verify", "check and", "then", "aur", "aur phir",  # Hinglish
    ]
    
    # Indicators of analytics needed
    analytics_keywords = [
        "total", "count", "average", "percentage", "summary", "breakdown",
        "statistics", "report", "how many", "kitne", "kitna",
    ]
    
    # Indicators of form/document tasks
    form_keywords = [
        "form", "excel", "spreadsheet", "document", "template", "fill out",
        "research form", "appraisal", "application",
    ]
    
    # Indicators of knowledge/RAG needed
    knowledge_keywords = [
        "what is", "kya hai", "explain", "how does", "policy", "regulation",
        "guideline", "procedure", "know about",
    ]
    
    task_types_needed = []
    is_complex = False
    
    # Check for multi-step patterns
    if any(k in goal_lower for k in multi_step_keywords):
        is_complex = True
    
    if any(k in goal_lower for k in analytics_keywords):
        task_types_needed.append("analytics")
    
    if any(k in goal_lower for k in form_keywords):
        task_types_needed.append("form")
        task_types_needed.append("document")
        is_complex = True
    
    if any(k in goal_lower for k in knowledge_keywords):
        task_types_needed.append("knowledge")
    
    # Always need data
    task_types_needed.insert(0, "data")
    
    # Determine final complexity
    if len(task_types_needed) >= 3 or is_complex:
        complexity = "complex"
    elif len(task_types_needed) >= 2:
        complexity = "moderate"
    else:
        complexity = "simple"
    
    # Deduplicate while preserving order
    seen = set()
    task_types_needed = [t for t in task_types_needed if not (t in seen or seen.add(t))]
    
    return complexity, task_types_needed


# ── Supervisor Agent ──────────────────────────────────────────────────────────

class SupervisorAgent(BaseAgent):
    """
    Supervisor Agent — central orchestrator.
    
    For simple goals: delegates directly to 1-2 agents.
    For complex goals: builds a TaskGraph and executes it.
    Always ends with ResponseAgent.
    """
    
    name = "SupervisorAgent"
    version = "1.0"
    task_types = ["supervisor", "orchestrate"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.REASONING,
        ModelCapability.PLANNING,
    }
    preferred_complexity = "complex"
    prefers_reasoning = True

    async def run(
        self,
        user_goal: str,
        agent_context: Dict[str, Any],
        complexity_override: str = None,
    ) -> Dict[str, Any]:
        """
        Main entry point for the multi-agent system.
        
        Args:
            user_goal: The raw user request
            agent_context: Scoped user context (capabilities, institute_id, etc.)
            complexity_override: Force a complexity level (for testing)
        
        Returns:
            Dict with 'response', 'task_id', 'agent_trace', 'budget_usage', 'warnings'
        """
        # 1. Classify complexity
        complexity, task_types = _classify_complexity(user_goal)
        if complexity_override:
            complexity = complexity_override
        
        logger.info(
            f"[Supervisor] Goal: '{user_goal[:80]}' → complexity={complexity} "
            f"task_types={task_types}"
        )
        
        # 2. Create task context
        ctx = make_task_context(user_goal, agent_context, complexity)
        ctx.emit(AgentEventType.AGENT_SELECTED, self.name, {
            "complexity": complexity, "task_types": task_types
        })
        
        try:
            # 3. Route based on complexity
            if complexity == "simple":
                result = await self._run_simple(ctx, task_types)
            else:
                result = await self._run_complex(ctx, task_types)
            
            # 4. Build final response
            return await self._build_final_response(ctx, result)
        
        except BudgetExceededError as e:
            logger.warning(f"[Supervisor] Budget exceeded for task {ctx.task_id}: {e}")
            return {
                "task_id": ctx.task_id,
                "response": (
                    "I started working on your request but reached my processing limit. "
                    "The task may be too complex for a single request. "
                    "Please try breaking it into smaller parts."
                ),
                "success": False,
                "error": "budget_exceeded",
                "budget_usage": ctx.budget.usage_summary(),
                "warnings": ["Task budget exceeded"],
                "agent_trace": [e.event_type for e in ctx.events],
            }
        
        except Exception as e:
            logger.error(f"[Supervisor] Unexpected error for task {ctx.task_id}: {e}", exc_info=True)
            return {
                "task_id": ctx.task_id,
                "response": "I encountered an unexpected error while processing your request. Please try again.",
                "success": False,
                "error": type(e).__name__,
                "budget_usage": ctx.budget.usage_summary(),
                "warnings": [],
                "agent_trace": [],
            }

    async def _run_simple(self, ctx: TaskContext, task_types: List[str]) -> Dict:
        """Simple path: call 1-2 agents directly."""
        results = {}
        
        for task_type in task_types[:2]:  # Max 2 for simple tasks
            agent = agent_registry.get_agent(task_type)
            if not agent:
                continue
            
            msg = AgentMessage.create(
                task_id=ctx.task_id,
                from_agent=self.name,
                to_agent=agent.name,
                purpose=ctx.user_goal,
                input_data={"user_goal": ctx.user_goal, **ctx.agent_context},
            )
            
            try:
                output = await agent.execute(msg, ctx)
                results[task_type] = output.to_dict()
            except Exception as e:
                logger.warning(f"[Supervisor] Agent {agent.name} failed: {e}")
                results[task_type] = AgentOutput.failure(agent.name, ctx.task_id, str(e)).to_dict()
        
        # Response synthesis
        response_agent = agent_registry.get_by_name("ResponseAgent")
        if response_agent and ctx.budget.can_model_call():
            resp_msg = AgentMessage.create(
                task_id=ctx.task_id,
                from_agent=self.name,
                to_agent="ResponseAgent",
                purpose="Synthesize final response",
                input_data={"user_goal": ctx.user_goal, "agent_results": results},
            )
            resp_output = await response_agent.execute(resp_msg, ctx)
            results["response"] = resp_output.to_dict()
        
        return results

    async def _run_complex(self, ctx: TaskContext, task_types: List[str]) -> Dict:
        """Complex path: build and execute a TaskGraph."""
        nodes = self._build_task_graph_nodes(ctx.user_goal, task_types, ctx.agent_context)
        
        try:
            graph = TaskGraph.build(nodes)
        except Exception as e:
            logger.error(f"[Supervisor] Failed to build task graph: {e}")
            # Fall back to simple mode
            return await self._run_simple(ctx, task_types)
        
        raw_results = await graph.execute(ctx)
        
        # Convert AgentOutput objects to dicts
        results = {
            node_id: output.to_dict()
            for node_id, output in raw_results.items()
        }
        
        # Final response synthesis (always)
        response_agent = agent_registry.get_by_name("ResponseAgent")
        if response_agent:
            resp_msg = AgentMessage.create(
                task_id=ctx.task_id,
                from_agent=self.name,
                to_agent="ResponseAgent",
                purpose="Synthesize final multi-agent response",
                input_data={
                    "user_goal": ctx.user_goal,
                    "agent_results": results,
                },
            )
            try:
                resp_output = await response_agent.execute(resp_msg, ctx)
                results["final_response"] = resp_output.to_dict()
            except Exception as e:
                logger.warning(f"[Supervisor] ResponseAgent failed: {e}")
        
        return results

    def _build_task_graph_nodes(
        self, user_goal: str, task_types: List[str], agent_context: Dict
    ) -> List[TaskNode]:
        """
        Build TaskGraph nodes based on identified task types.
        
        Node dependency pattern:
          data → analytics → validation (if needed)
          data → form_analysis
          knowledge (independent)
          response (depends on all)
        """
        nodes = []
        all_node_ids = []
        
        # Node 1: Data retrieval (always first)
        if "data" in task_types or True:  # Always include
            data_node = TaskNode(
                node_id="data_retrieval",
                task_type="data",
                purpose=f"Retrieve relevant data for: {user_goal[:80]}",
                input_data={"user_goal": user_goal, **{
                    k: v for k, v in agent_context.items()
                    if k in ("user_id", "institute_id", "capabilities", "workspace_path")
                }},
                depends_on=[],
            )
            nodes.append(data_node)
            all_node_ids.append("data_retrieval")
        
        # Node 2: Knowledge retrieval (parallel with data)
        if "knowledge" in task_types:
            knowledge_node = TaskNode(
                node_id="knowledge_retrieval",
                task_type="knowledge",
                purpose=f"Search knowledge base for: {user_goal[:80]}",
                input_data={"query": user_goal, "context": agent_context},
                depends_on=[],  # Runs in parallel with data retrieval
            )
            nodes.append(knowledge_node)
            all_node_ids.append("knowledge_retrieval")
        
        # Node 3: Analytics (depends on data)
        if "analytics" in task_types:
            analytics_node = TaskNode(
                node_id="analytics",
                task_type="analytics",
                purpose=f"Analyze retrieved data for: {user_goal[:60]}",
                input_data={"user_goal": user_goal},
                depends_on=["data_retrieval"],
            )
            nodes.append(analytics_node)
            all_node_ids.append("analytics")
        
        # Node 4: Form analysis (depends on data)
        if "form" in task_types:
            form_node = TaskNode(
                node_id="form_analysis",
                task_type="form",
                purpose=f"Analyze form schema for: {user_goal[:60]}",
                input_data={"user_goal": user_goal, **agent_context},
                depends_on=["data_retrieval"],
            )
            nodes.append(form_node)
            all_node_ids.append("form_analysis")
        
        # Node 5: Document inspection (if document mentioned)
        if "document" in task_types:
            doc_node = TaskNode(
                node_id="document_inspection",
                task_type="document",
                purpose=f"Inspect document for: {user_goal[:60]}",
                input_data={"user_goal": user_goal, **agent_context},
                depends_on=["data_retrieval"],
            )
            nodes.append(doc_node)
            all_node_ids.append("document_inspection")
        
        return nodes

    async def _build_final_response(self, ctx: TaskContext, results: Dict) -> Dict:
        """Build the final API response dict with GroundingGate."""
        # Get the synthesized response text
        response_text = ""
        evidence_pool: List[VerificationEvidence] = []
        verification_results: List[VerificationResult] = []
        
        for key, result in results.items():
            if isinstance(result, dict):
                resp_data = result.get("data", {})
                if key in ("final_response", "response") and "response_text" in resp_data:
                    response_text = resp_data["response_text"]
                # Collect evidence and verification results if present
                if "evidence_list" in resp_data:
                    evidence_pool.extend(resp_data["evidence_list"])
                if "verification_result" in resp_data:
                    verification_results.append(resp_data["verification_result"])
        
        if not response_text:
            # Fallback: compile from findings
            all_findings = []
            for r in results.values():
                if isinstance(r, dict):
                    all_findings.extend(r.get("findings", []))
            response_text = "\n".join(f"• {f}" for f in all_findings[:10]) or "Task completed."
        
        # Collect all warnings
        all_warnings = []
        for r in results.values():
            if isinstance(r, dict):
                all_warnings.extend(r.get("warnings", []))
        
        # Apply Step 10 Grounding Gate
        gate_result = response_grounding_gate.apply(
            task_id=ctx.task_id,
            proposed_response=response_text,
            evidence_pool=evidence_pool,
            verification_results=verification_results,
        )
        
        # Get actual final status from checkpoints
        checkpoints = await checkpoint_manager.get_checkpoints(ctx.task_id)
        final_status = checkpoint_manager.get_task_final_status(checkpoints)
        if final_status == TaskFinalStatus.NOT_VERIFIED:
            # Fallback to gate estimate
            final_status = gate_result.final_task_status
        
        # Merge warnings
        final_warnings = list(set(all_warnings + gate_result.warnings_added))
        
        return {
            "task_id": ctx.task_id,
            "response": gate_result.grounded_response,
            "success": final_status in (TaskFinalStatus.COMPLETED, TaskFinalStatus.COMPLETED_WITH_WARNINGS),
            "status": final_status.value,
            "budget_usage": ctx.budget.usage_summary(),
            "warnings": list(set(all_warnings))[:10],
            "agent_trace": [
                {"event": e.event_type.value, "agent": e.agent}
                for e in ctx.events[-20:]  # Last 20 events
            ],
            "context": ctx.to_summary(),
        }

    # BaseAgent compatibility
    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        result = await self.run(message.input_data.get("user_goal", ""), ctx.agent_context)
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary="Supervisor completed multi-agent orchestration",
            data=result,
        )


# ── Singleton ─────────────────────────────────────────────────────────────────

supervisor_agent = SupervisorAgent()
