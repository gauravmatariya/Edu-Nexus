import json
import time
import logging
from typing import Dict, Any, List, Optional
from datetime import datetime

from app.schemas.intelligence_schemas import InstitutionalContext, ChatMessage
from app.services.ai.manager import ai_manager
from app.services.intelligence.prompt_templates import (
    CONTEXT_AWARE_RECOMMENDATION_PROMPT,
    CONVERSATIONAL_QUERY_PROMPT,
    PREDICTIVE_ANALYSIS_PROMPT,
    ANOMALY_EXPLANATION_PROMPT,
)

logger = logging.getLogger("ai_backend.intelligence.reasoning")

class ReasoningEngine:
    """Central AI reasoning orchestrator."""

    def __init__(self):
        self.provider = ai_manager

    async def generate_recommendations(self, context: InstitutionalContext) -> List[Dict[str, Any]]:
        """Generates proactive recommendations based on institutional context."""
        
        system_prompt = CONTEXT_AWARE_RECOMMENDATION_PROMPT.format(
            role=context.role,
            department=context.department or "Not specified",
            current_view=context.current_view or "Not specified",
            document_category=context.document_category or "Not specified",
            workspace_context=self._format_workspace(context),
            accreditation_state=self._format_accreditation(context),
            recent_history=self._format_history(context),
        )

        user_message = "Analyze my context and provide recommendations."

        try:
            start_time = time.time()
            # Ensure JSON output by specifying it in the message
            response_text = await self.provider.chat_completion(
                system_prompt=system_prompt,
                user_message=user_message + " Return only valid JSON.",
                options={"response_format": {"type": "json_object"}}
            )
            
            # The LLM may return an object with a recommendations key or just a list.
            # Handle both formats.
            parsed = json.loads(response_text)
            logger.info(f"Generated recommendations in {time.time() - start_time:.2f}s")
            
            if isinstance(parsed, list):
                return parsed
            elif isinstance(parsed, dict):
                return parsed.get("recommendations", [])
            else:
                return []
                
        except Exception as e:
            logger.error(f"Failed to generate recommendations: {e}")
            return []

    async def chat_completion(
        self, 
        message: str, 
        context: InstitutionalContext, 
        history: List[ChatMessage], 
        sources: List[Dict[str, Any]]
    ) -> str:
        """Handles multi-turn conversational queries."""
        
        system_prompt = CONVERSATIONAL_QUERY_PROMPT.format(
            role=context.role,
            department=context.department or "Not specified",
            workspace_context=self._format_workspace(context),
            sources=json.dumps(sources, default=str),
            history="\n".join([f"{m.role}: {m.content}" for m in history[-5:]]),
        )

        try:
            start_time = time.time()
            response_text = await self.provider.chat_completion(
                system_prompt=system_prompt,
                user_message=message
            )
            logger.info(f"Generated chat response in {time.time() - start_time:.2f}s")
            return response_text
        except Exception as e:
            logger.error(f"Chat completion failed: {e}")
            return "I apologize, but I encountered an error while processing your request."

    def _format_workspace(self, context: InstitutionalContext) -> str:
        if not context.workspace_state:
            return "No active module."
        ws = context.workspace_state
        return f"Module: {ws.module_id} | Status: {ws.status} | Completion: {ws.completion_percentage}%"

    def _format_accreditation(self, context: InstitutionalContext) -> str:
        if not context.accreditation_state:
            return "Unknown"
        acc = context.accreditation_state
        return f"{acc.target_framework} ({acc.active_cycle}) - Score: {acc.readiness_score}"

    def _format_history(self, context: InstitutionalContext) -> str:
        if not context.recent_history:
            return "No recent activity."
        return json.dumps(context.recent_history, default=str)
