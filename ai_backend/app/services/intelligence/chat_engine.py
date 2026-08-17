"""
app/services/intelligence/chat_engine.py — Step 9: Personal Memory Integration

Step 5 architecture (preserved):
  UserMessage
    → InformationNeedClassifier
    → Supervisor dispatch → DataAgent / KnowledgeAgent
    → grounded_chat_completion

Step 9 additions:
  BEFORE LLM call:
    → ContextCompiler.build() (memories + personalization + bounded context)
  AFTER response (async, non-blocking):
    → MemoryExtractor.extract_and_save() (detect + save explicit preferences)
    → ConversationSummarizer.maybe_summarize_session() (at 10+ messages)

Security: memory service failures are non-fatal — chat always continues.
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

# ── Step 9: Memory Services (lazy, non-fatal if unavailable) ──────────────────
try:
    from app.services.memory.context_compiler import context_compiler
    from app.services.memory.extractor import memory_extractor
    from app.services.memory.summarizer import conversation_summarizer
    from app.services.memory.models import ContextBudget
    _MEMORY_AVAILABLE = True
except Exception as _mem_import_err:
    context_compiler       = None  # type: ignore
    memory_extractor       = None  # type: ignore
    conversation_summarizer = None  # type: ignore
    ContextBudget          = None  # type: ignore
    _MEMORY_AVAILABLE      = False
    logging.getLogger(__name__).warning(
        "[ChatEngine] Step 9 memory services unavailable (non-fatal): %s", _mem_import_err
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

        # ── Supervisor dispatch — DATA/KNOWLEDGE GATHERING ONLY ──────────────
        # IMPORTANT: Agents only gather data here. The FINAL LLM call uses
        # the ContextCompiler-built context (Step 9) below.

        live_grounding       = ""
        knowledge_context    = ""
        citations:           List[Dict[str, Any]] = []
        has_knowledge        = False
        insufficient_evidence = False
        live_tool_results    = {}

        if need == InformationNeed.DATA_ONLY:
            live_grounding, live_tool_results = await self._run_data_agent(
                request, agent_context, request_id
            )

        elif need == InformationNeed.KNOWLEDGE_ONLY:
            knowledge_context, citations, has_knowledge, insufficient_evidence = \
                await self._run_knowledge_agent(request, agent_context, request_id)

        elif need == InformationNeed.KNOWLEDGE_AND_DATA:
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
                        asyncio.create_task(log_conflict_events(conflict_events))
                except Exception as e:
                    logger.warning("[ChatEngine] ConflictDetector error (non-fatal): %s", e)

        # ── Step 9: Build compiled context (memory + personalization) ─────────
        compiled_context = None
        session_summary  = getattr(session, "summary", None)
        if _MEMORY_AVAILABLE and context_compiler:
            try:
                from app.core.config import settings
                budget = ContextBudget(
                    max_recent_messages = getattr(settings, "MEMORY_MAX_RECENT_MESSAGES", 10),
                    max_memories        = getattr(settings, "MEMORY_MAX_INJECTED_MEMORIES", 5),
                    max_rag_chunks      = getattr(settings, "MEMORY_MAX_RAG_CHUNKS", 5),
                    max_total_tokens    = getattr(settings, "MEMORY_CONTEXT_MAX_TOKENS", 3000),
                )
                compiled_context = await context_compiler.build(
                    user_goal         = request.message,
                    live_context      = request.context,
                    session_messages  = session.messages,
                    session_summary   = session_summary,
                    live_grounding    = live_grounding,
                    knowledge_context = knowledge_context,
                    budget            = budget,
                )
            except Exception as _ctx_err:
                logger.warning(
                    "[ChatEngine] ContextCompiler failed (non-fatal, using fallback): %s", _ctx_err
                )
                compiled_context = None

        # ── Final LLM call (SINGLE CALL — memory-aware or standard fallback) ──
        if compiled_context and _MEMORY_AVAILABLE:
            # Step 9: Use memory-grounded path for ALL information needs
            response_text = await self.reasoning.memory_grounded_chat(
                message           = request.message,
                compiled_context  = compiled_context,
                live_context      = request.context,
                knowledge_section = knowledge_context,
                live_data_section = live_grounding,
            )
        elif need == InformationNeed.GENERAL:
            # Fallback: no memory available — standard conversational
            response_text = await self.reasoning.chat_completion(
                message  = request.message,
                context  = request.context,
                history  = session.messages,
                sources  = [],
            )
        elif need == InformationNeed.DATA_ONLY:
            response_text = await self.reasoning.grounded_chat_completion(
                message        = request.message,
                context        = request.context,
                history        = session.messages,
                live_grounding = live_grounding,
            )
        elif need == InformationNeed.KNOWLEDGE_ONLY:
            response_text = await self.reasoning.grounded_chat_completion(
                message               = request.message,
                context               = request.context,
                history               = session.messages,
                knowledge_context     = knowledge_context,
                citations             = citations,
                has_knowledge         = has_knowledge,
                insufficient_evidence = insufficient_evidence,
            )
        else:  # KNOWLEDGE_AND_DATA fallback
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
                "memory_used":     bool(compiled_context and getattr(compiled_context, "memory_block", "")),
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

        # ── Step 9: Async memory tasks (non-blocking, fire-and-forget) ────────
        if _MEMORY_AVAILABLE:
            user_id      = request.context.user_id
            institute_id = request.context.institute_id

            if memory_extractor:
                asyncio.create_task(
                    memory_extractor.extract_and_save(
                        user_message        = request.message,
                        assistant_response  = response_text,
                        user_id             = user_id,
                        institute_id        = institute_id,
                        department_id       = getattr(request.context, "department", None),
                    )
                )

            if conversation_summarizer:
                msg_count     = len(session.messages)
                last_sum_count = getattr(session, "lastSummarizedAtCount", 0) or 0
                if await conversation_summarizer.should_summarize(msg_count, last_sum_count):
                    asyncio.create_task(
                        conversation_summarizer.maybe_summarize_session(
                            session_doc = {
                                "userId":               user_id,
                                "conversationId":       session.session_id,
                                "messages":             [
                                    {"role": m.role, "content": m.content}
                                    for m in session.messages
                                ],
                                "summary":              session_summary,
                                "lastSummarizedAtCount": last_sum_count,
                            },
                            db         = get_db(),
                            collection = "agent_sessions",
                        )
                    )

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
