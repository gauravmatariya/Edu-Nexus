"""
app/services/intelligence/chat_engine.py — Step 5: Supervisor Dispatch + RAG Integration

Step 4 architecture:
  UserMessage → DataAgent (if needed) → ReasoningEngine → Response

Step 5 architecture:
  UserMessage
    → InformationNeedClassifier (heuristic, no LLM)
    → Supervisor dispatch:
        GENERAL            → ReasoningEngine (plain LLM)
        DATA_ONLY          → DataAgent → grounded_chat_completion
        KNOWLEDGE_ONLY     → KnowledgeAgent → grounded_chat_completion
        KNOWLEDGE_AND_DATA → DataAgent + KnowledgeAgent (parallel) → grounded_chat_completion
    → ConflictDetector (if both agents ran)
    → grounded_chat_completion (RAG grounding contract)
    → Response with citations
"""

import time
import uuid
import asyncio
import logging
from typing import AsyncGenerator, Any, Dict, List, Optional
from datetime import datetime, timezone

from app.db.connection import get_db
from app.schemas.intelligence_schemas import (
    ChatSession,
    ChatMessage,
    ChatRequest,
    InstitutionalContext,
)
from app.services.intelligence.reasoning_engine import ReasoningEngine
from app.services.intelligence.governance_engine import GovernanceEngine
from app.services.intelligence.information_need_classifier import (
    InformationNeed,
    classify as classify_need,
)

logger = logging.getLogger(__name__)


# ── Lazy singletons ───────────────────────────────────────────────────────────

_data_agent_instance = None
_knowledge_agent_instance = None


def _get_data_agent():
    global _data_agent_instance
    if _data_agent_instance is None:
        try:
            from app.services.agents.data_agent import DataAgent
            _data_agent_instance = DataAgent()
        except Exception as e:
            logger.warning("[ChatEngine] DataAgent unavailable: %s", e)
    return _data_agent_instance


def _get_knowledge_agent():
    global _knowledge_agent_instance
    if _knowledge_agent_instance is None:
        try:
            from app.services.agents.knowledge_agent import KnowledgeAgent
            _knowledge_agent_instance = KnowledgeAgent()
        except Exception as e:
            logger.warning("[ChatEngine] KnowledgeAgent unavailable: %s", e)
    return _knowledge_agent_instance


def _build_agent_context(context: InstitutionalContext) -> Dict[str, Any]:
    """Build agent_context dict from InstitutionalContext for agent calls."""
    workspace = {}
    if context.workspace_state:
        ws = context.workspace_state
        workspace = {
            "module_id":   getattr(ws, "module_id", ""),
            "module_name": getattr(ws, "module_name", ""),
            "form_id":     getattr(ws, "form_id", ""),
            "status":      getattr(ws, "status", ""),
        }
    return {
        "user": {
            "id":          context.user_id,
            "role":        getattr(context, "role", "faculty"),
            "instituteId": context.institute_id,
            "department":  getattr(context, "department", ""),
        },
        "capabilities": {
            "canReadData":      True,
            "canWriteData":     False,
            "canGenerateFiles": False,
            "canViewAnalytics": True,
        },
        "workspace": workspace,
        "location":  {},
    }


class ChatEngine:
    """
    Manages chat sessions, history, supervisor dispatch, and RAG grounding.

    Step 5 changes:
      - Uses InformationNeedClassifier to route to correct agents
      - Runs DataAgent + KnowledgeAgent in parallel for KNOWLEDGE_AND_DATA
      - Invokes ConflictDetector when both agents return results
      - Calls reasoning_engine.grounded_chat_completion() for RAG responses
    """

    def __init__(self):
        self.reasoning = ReasoningEngine()

    async def get_or_create_session(
        self, session_id: str, context: InstitutionalContext
    ) -> ChatSession:
        db = get_db()
        if session_id:
            session_doc = await db.ai_sessions.find_one({"sessionId": session_id})
            if session_doc:
                return ChatSession(**session_doc)

        new_session = ChatSession(
            session_id=session_id or str(uuid.uuid4()),
            user_id=context.user_id,
            institute_id=context.institute_id,
            context=context,
        )
        await db.ai_sessions.insert_one(new_session.model_dump())
        return new_session

    async def save_session(self, session: ChatSession):
        db = get_db()
        session.updated_at = datetime.now(timezone.utc)
        await db.ai_sessions.update_one(
            {"session_id": session.session_id},
            {"$set": session.model_dump()},
            upsert=True,
        )

    async def process_message(self, request: ChatRequest) -> str:
        """Processes a single message and returns the full response (non-streaming)."""
        session = await self.get_or_create_session(request.session_id, request.context)

        user_msg = ChatMessage(role="user", content=request.message)
        session.messages.append(user_msg)

        # ── Step 5: Classify information need ────────────────────────────────
        need = classify_need(request.message)
        agent_context = _build_agent_context(request.context)
        request_id = str(uuid.uuid4())[:8]

        logger.info(
            "[ChatEngine] message='%s...' need=%s user=%s",
            request.message[:60], need.value, request.context.user_id
        )

        # ── Supervisor dispatch ───────────────────────────────────────────────
        live_grounding       = ""
        knowledge_context    = ""
        citations:           List[Dict[str, Any]] = []
        has_knowledge        = False
        insufficient_evidence = False
        live_tool_results    = {}

        if need == InformationNeed.GENERAL:
            # Pure conversational — no agents, standard prompt
            response_text = await self.reasoning.chat_completion(
                message  = request.message,
                context  = request.context,
                history  = session.messages,
                sources  = [],
            )

        elif need == InformationNeed.DATA_ONLY:
            live_grounding, live_tool_results = await self._run_data_agent(
                request, agent_context, request_id
            )
            response_text = await self.reasoning.grounded_chat_completion(
                message        = request.message,
                context        = request.context,
                history        = session.messages,
                live_grounding = live_grounding,
            )

        elif need == InformationNeed.KNOWLEDGE_ONLY:
            knowledge_context, citations, has_knowledge, insufficient_evidence = \
                await self._run_knowledge_agent(request, agent_context, request_id)
            response_text = await self.reasoning.grounded_chat_completion(
                message               = request.message,
                context               = request.context,
                history               = session.messages,
                knowledge_context     = knowledge_context,
                citations             = citations,
                has_knowledge         = has_knowledge,
                insufficient_evidence = insufficient_evidence,
            )

        else:  # KNOWLEDGE_AND_DATA — parallel execution
            data_task = asyncio.create_task(
                self._run_data_agent(request, agent_context, request_id)
            )
            knowledge_task = asyncio.create_task(
                self._run_knowledge_agent(request, agent_context, request_id)
            )

            (live_grounding, live_tool_results), \
            (knowledge_context, citations, has_knowledge, insufficient_evidence) = \
                await asyncio.gather(data_task, knowledge_task)

            # ── Conflict detection ────────────────────────────────────────
            if citations and live_tool_results:
                try:
                    from app.services.knowledge.conflict_detector import (
                        detect_conflict, log_conflict_events
                    )
                    citation_chunks = [{**c, "text_preview": ""} for c in citations]
                    has_conflict, conflict_events = detect_conflict(
                        knowledge_chunks   = citation_chunks,
                        live_tool_results  = live_tool_results,
                        agent_context      = agent_context,
                        request_id         = request_id,
                    )
                    if has_conflict:
                        # Non-blocking persistence
                        asyncio.create_task(log_conflict_events(conflict_events))
                except Exception as e:
                    logger.warning("[ChatEngine] ConflictDetector error (non-fatal): %s", e)

            response_text = await self.reasoning.grounded_chat_completion(
                message               = request.message,
                context               = request.context,
                history               = session.messages,
                live_grounding        = live_grounding,
                knowledge_context     = knowledge_context,
                citations             = citations,
                has_knowledge         = has_knowledge,
                insufficient_evidence = insufficient_evidence and not live_grounding,
            )

        # ── Governance log (non-blocking) ─────────────────────────────────
        asyncio.create_task(GovernanceEngine.log_action(
            action       = "chat_completion",
            user_id      = request.context.user_id,
            institute_id = request.context.institute_id,
            details      = {
                "message":         request.message[:200],
                "response_length": len(response_text),
                "information_need": need.value,
                "data_grounded":   bool(live_grounding),
                "knowledge_grounded": has_knowledge,
                "citations":       len(citations),
            },
            severity="Info"
        ))

        assistant_msg = ChatMessage(
            role    = "assistant",
            content = response_text,
            sources = citations,
        )
        session.messages.append(assistant_msg)
        await self.save_session(session)
        return response_text

    # ── Agent runners ─────────────────────────────────────────────────────────

    async def _run_data_agent(
        self,
        request:       ChatRequest,
        agent_context: Dict[str, Any],
        request_id:    str,
    ):
        """Run DataAgent, return (grounding_text, raw_tool_results)."""
        data_agent = _get_data_agent()
        if not data_agent:
            return "", {}
        try:
            data_result = await data_agent.run(
                intent        = "DATA_QUERY",
                user_prompt   = request.message,
                agent_context = agent_context,
            )
            grounding = data_result.grounding_context if data_result.has_data else ""
            raw_data  = data_result.raw_data if hasattr(data_result, "raw_data") else {}
            logger.info("[ChatEngine] DataAgent: has_data=%s", data_result.has_data)
            return grounding, raw_data
        except Exception as e:
            logger.warning("[ChatEngine] DataAgent error (non-fatal): %s", e)
            return "", {}

    async def _run_knowledge_agent(
        self,
        request:       ChatRequest,
        agent_context: Dict[str, Any],
        request_id:    str,
    ):
        """Run KnowledgeAgent, return (context_text, citations, has_knowledge, insufficient)."""
        knowledge_agent = _get_knowledge_agent()
        if not knowledge_agent:
            return "", [], False, True
        try:
            k_result = await knowledge_agent.run(
                user_prompt   = request.message,
                agent_context = agent_context,
                request_id    = request_id,
            )
            logger.info(
                "[ChatEngine] KnowledgeAgent: has_knowledge=%s insufficient=%s",
                k_result.has_knowledge, k_result.insufficient_evidence
            )
            return (
                k_result.grounding_context,
                k_result.citations,
                k_result.has_knowledge,
                k_result.insufficient_evidence,
            )
        except Exception as e:
            logger.warning("[ChatEngine] KnowledgeAgent error (non-fatal): %s", e)
            return "", [], False, True

    async def stream_response(self, request: ChatRequest) -> AsyncGenerator[str, None]:
        """
        SSE streaming response.
        Processes message fully then streams text in chunks.
        """
        response_text = await self.process_message(request)

        chunk_size = 15
        for i in range(0, len(response_text), chunk_size):
            chunk = response_text[i: i + chunk_size]
            yield f"data: {chunk}\n\n"
            await asyncio.sleep(0.05)

        yield "data: [DONE]\n\n"
