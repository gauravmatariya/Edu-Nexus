"""
app/services/agents/response_agent.py — Response Synthesis Agent

Combines verified results from all agents into a coherent final response.

Principles:
  - Uses only grounded knowledge (no fabrication)
  - Clearly marks what is unavailable
  - Lists warnings prominently
  - Does NOT expose internal chain-of-thought, agent names, or implementation details
  - Response is always natural language (not raw JSON)
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional, Set

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability

logger = logging.getLogger("ai_backend.agents.response")


class ResponseAgent(BaseAgent):
    """
    Response Synthesis Agent.
    
    Final agent in every multi-agent pipeline.
    Combines findings from all previous agents into a user-facing response.
    
    Does NOT expose:
    - Internal agent names (DataAgent, AnalyticsAgent, etc.)
    - Provider/model names
    - Stack traces
    - API keys or internal URLs
    """
    
    name = "ResponseAgent"
    version = "1.0"
    task_types = ["response", "synthesize", "summarize_results"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.REASONING,
    }
    preferred_complexity = "moderate"
    prefers_reasoning = True

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": "final synthesis"})
        
        input_data = message.input_data
        user_goal = input_data.get("user_goal") or ctx.user_goal
        
        # Gather all agent results from input_data and dependency results
        agent_results = self._collect_results(input_data, ctx)
        
        # Collect all findings and warnings
        all_findings = []
        all_warnings = []
        all_data = {}
        
        for result in agent_results.values():
            all_findings.extend(result.get("findings", []))
            all_warnings.extend(result.get("warnings", []))
            if result.get("data"):
                all_data.update(result["data"])
        
        # Synthesize with model
        if ctx.budget.can_model_call():
            final_response = await self._synthesize(
                user_goal, all_findings, all_warnings, all_data, ctx
            )
        else:
            # Fallback: compile findings without model call
            final_response = self._compile_without_model(
                user_goal, all_findings, all_warnings
            )
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary="Final response synthesized.",
            data={
                "response_text": final_response,
                "findings_count": len(all_findings),
                "warnings_count": len(all_warnings),
                "has_warnings": len(all_warnings) > 0,
            },
            findings=all_findings[:5],   # Top-level summary findings only
            warnings=all_warnings,
            confidence=self._compute_confidence(agent_results, all_warnings),
        )

    def _collect_results(self, input_data: Dict, ctx: TaskContext) -> Dict[str, Dict]:
        """Collect all agent result dicts from input_data (dependency injection)."""
        results = {}
        
        # Direct agent_results dict
        if "agent_results" in input_data:
            for k, v in input_data["agent_results"].items():
                if isinstance(v, dict):
                    results[k] = v
        
        # From task graph dependency injection (dep_* keys)
        for key, val in input_data.items():
            if key.startswith("dep_") and isinstance(val, dict):
                results[key] = val
        
        # From task context result_cache
        for cache_key, cached_val in ctx.result_cache.items():
            if isinstance(cached_val, dict) and cache_key not in results:
                results[cache_key] = {"data": cached_val, "findings": [], "warnings": []}
        
        return results

    async def _synthesize(
        self,
        user_goal: str,
        findings: List[str],
        warnings: List[str],
        data: Dict,
        ctx: TaskContext,
    ) -> str:
        """Use model to synthesize a coherent, grounded response."""
        findings_text = "\n".join(f"• {f}" for f in findings[:20]) or "No specific findings available."
        warnings_text = "\n".join(f"⚠ {w}" for w in warnings[:10]) if warnings else "None."
        
        # Limit data preview to avoid context overflow
        data_preview = ""
        if data:
            important_keys = [
                "total_records", "completion_pct", "missing_analysis",
                "summary", "completion", "is_valid", "response_text"
            ]
            filtered_data = {k: v for k, v in data.items() if k in important_keys}
            if filtered_data:
                import json
                data_preview = f"\n\nKey computed values:\n{json.dumps(filtered_data, default=str)[:800]}"
        
        system = (
            "You are a helpful AI assistant for an academic management system (EduNexus). "
            "Synthesize the provided findings into a clear, accurate, and helpful response for the user. "
            "\n\nRules:\n"
            "1. Only use information from the provided findings and data — do NOT fabricate.\n"
            "2. If information is unavailable, say so explicitly.\n"
            "3. Mention warnings prominently.\n"
            "4. Do NOT expose internal system details, agent names, or model names.\n"
            "5. Use a professional but approachable tone.\n"
            "6. Be concise — answer the user's actual goal directly.\n"
            "7. Respond in the same language the user's goal was written in.\n"
            "8. Adapt your language based on verification certainty:\n"
            "   - If fully verified: '42 records were found.'\n"
            "   - If inferred/unverified: 'Approximately 42 records were found.' or 'I could not fully verify this.'"
        )
        
        user_msg = (
            f"User's goal: {user_goal}\n\n"
            f"Verified findings:\n{findings_text}"
            f"{data_preview}\n\n"
            f"Warnings:\n{warnings_text}\n\n"
            "Write a clear, direct response addressing the user's goal using ONLY the above information."
        )
        
        response = await self.call_model(system, user_msg, ctx, task_type_override="response")
        return response.strip()

    def _compile_without_model(
        self, user_goal: str, findings: List[str], warnings: List[str]
    ) -> str:
        """Fallback: compile response from findings without a model call."""
        parts = [f"Regarding your request: '{user_goal[:100]}'\n"]
        
        if findings:
            parts.append("Here is what was found:\n")
            for f in findings[:10]:
                parts.append(f"• {f}")
        else:
            parts.append("No specific findings were obtained.")
        
        if warnings:
            parts.append("\nImportant notes:")
            for w in warnings[:5]:
                parts.append(f"⚠ {w}")
        
        return "\n".join(parts)

    def _compute_confidence(self, agent_results: Dict, warnings: List[str]) -> float:
        """Confidence based on how many agents produced successful results."""
        if not agent_results:
            return 0.3
        
        successful = sum(1 for r in agent_results.values() if r.get("success", True))
        total = len(agent_results)
        base = successful / max(total, 1)
        
        # Penalize for warnings
        if len(warnings) > 3:
            base -= 0.1
        
        return max(0.3, round(base, 2))
