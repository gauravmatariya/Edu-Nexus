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
    RAG_GROUNDED_RESPONSE_PROMPT,
    INSUFFICIENT_EVIDENCE_RESPONSE,
    # Step 9: Memory-aware prompt
    RAG_GROUNDED_MEMORY_PROMPT,
    PERSONAL_COPILOT_SYSTEM_PROMPT,
)

# Step 9: CompiledContext (lazy import to avoid circular deps)
try:
    from app.services.memory.models import CompiledContext as _CompiledContext
except ImportError:
    _CompiledContext = None  # type: ignore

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

    async def grounded_chat_completion(
        self,
        *,
        message:           str,
        context:           InstitutionalContext,
        history:           List[ChatMessage],
        live_grounding:    str = "",
        knowledge_context: str = "",
        citations:         List[Dict[str, Any]] = None,
        has_knowledge:     bool = False,
        insufficient_evidence: bool = False,
    ) -> str:
        """
        Step 5: RAG-grounded chat completion.

        Merges live tool data (live_grounding) and knowledge base context
        (knowledge_context) into a single structured prompt governed by
        the Grounding Contract.

        Rules enforced in prompt:
          - Live data wins for current state
          - Knowledge wins for definitions/explanations
          - Never fabricate citations
          - Insufficient evidence → honest response
        """
        # If absolutely no evidence and no context, use insufficient evidence response
        if insufficient_evidence and not live_grounding and not knowledge_context:
            return INSUFFICIENT_EVIDENCE_RESPONSE

        # Build section blocks
        live_data_section = ""
        if live_grounding:
            live_data_section = f"LIVE DATA (current authoritative state):\n{live_grounding}"
        else:
            live_data_section = "LIVE DATA: Not available for this query."

        knowledge_section = ""
        if has_knowledge and knowledge_context:
            knowledge_section = f"KNOWLEDGE BASE (definitions, policies, form explanations):\n{knowledge_context}"
        elif insufficient_evidence:
            knowledge_section = (
                "KNOWLEDGE BASE: No verified EduNexus knowledge found for this query.\n"
                "Do not invent definitions or policy rules."
            )
        else:
            knowledge_section = "KNOWLEDGE BASE: Not applicable for this query."

        # Append citations summary if available
        if citations:
            cit_lines = ["\nCITATIONS (use these exact references, no others):"]
            for i, cit in enumerate(citations[:3], 1):
                fname = cit.get("source_filename", "")
                section = cit.get("section", "")
                cit_lines.append(
                    f"  [{i}] {cit.get('title', 'EduNexus Document')}"
                    + (f" (File: {fname})" if fname else "")
                    + (f" — Section: {section}" if section else "")
                )
            knowledge_section += "\n" + "\n".join(cit_lines)

        system_prompt = RAG_GROUNDED_RESPONSE_PROMPT.format(
            role              = context.role,
            department        = context.department or "Not specified",
            workspace_context = self._format_workspace(context),
            live_data_section = live_data_section,
            knowledge_section = knowledge_section,
            history           = "\n".join([f"{m.role}: {m.content}" for m in history[-5:]]),
        )

        try:
            start_time = time.time()
            response_text = await self.provider.chat_completion(
                system_prompt=system_prompt,
                user_message=message,
            )
            logger.info(
                "[ReasoningEngine] Grounded chat in %.2fs | live=%s | knowledge=%s",
                time.time() - start_time,
                bool(live_grounding),
                has_knowledge,
            )
            return response_text
        except Exception as e:
            logger.error("[ReasoningEngine] Grounded chat failed: %s", e)
            return "I apologize, but I encountered an error while processing your request."

    async def memory_grounded_chat(
        self,
        *,
        message:          str,
        compiled_context: Any,  # CompiledContext from ContextCompiler
        live_context:     InstitutionalContext,
        knowledge_section: str = "",
        live_data_section: str = "",
    ) -> str:
        """
        Step 9: Memory-aware grounded chat.

        Uses CompiledContext (built by ContextCompiler) which includes:
          - Live authenticated context (highest priority)
          - Conversation summary + recent messages
          - Relevant personal memories (advisory)
          - Personalization hints

        Falls back to grounded_chat_completion on any failure.
        """
        try:
            # Extract compiled sections (fail gracefully to empty strings)
            live_block     = getattr(compiled_context, "live_context_block", "") or ""
            recent_block   = getattr(compiled_context, "recent_messages_block", "") or ""
            memory_block   = getattr(compiled_context, "memory_block", "") or ""
            person_block   = getattr(compiled_context, "personalization_block", "") or ""
            transparency   = getattr(compiled_context, "memory_transparency", None) or ""
            summary        = getattr(compiled_context, "conversation_summary", "") or ""

            # Build memory section (only if memories exist)
            memory_section = ""
            if memory_block:
                memory_section = (
                    "━━━ PERSONAL MEMORY [advisory — not authoritative] ━━━\n"
                    + memory_block
                )

            # Build recent context including summary
            full_recent = recent_block
            if summary:
                full_recent = f"[Conversation summary]: {summary}\n\n{recent_block}"

            # Build the full system prompt using the memory template
            system_prompt = RAG_GROUNDED_MEMORY_PROMPT.format(
                institute_id      = live_context.institute_id,
                live_context_block= live_block,
                knowledge_section = knowledge_section or "Not applicable for this query.",
                live_data_section = live_data_section or "LIVE DATA: Not available for this query.",
                recent_messages_block = full_recent or "No recent conversation.",
                memory_section    = memory_section,
                personalization_block = person_block,
            )

            # Append transparency note to user message (not to system prompt)
            user_msg = message
            if transparency:
                # Will be appended to response by caller, not injected into question
                pass

            start_time = time.time()
            response_text = await self.provider.chat_completion(
                system_prompt=system_prompt,
                user_message=user_msg,
            )

            # Append transparency note to response (so user knows memory was used)
            if transparency and response_text:
                response_text = response_text.rstrip() + "\n\n" + transparency

            logger.info(
                "[ReasoningEngine] Memory-grounded chat in %.2fs | "
                "memories=%s personalization=%s",
                time.time() - start_time,
                bool(memory_block),
                bool(person_block),
            )
            return response_text

        except Exception as e:
            logger.error("[ReasoningEngine] memory_grounded_chat failed, falling back: %s", e)
            # Fall back to the existing grounded chat
            history = []
            return await self.grounded_chat_completion(
                message=message,
                context=live_context,
                history=history,
                has_knowledge=bool(knowledge_section),
                knowledge_context=knowledge_section,
                live_grounding=live_data_section,
            )
