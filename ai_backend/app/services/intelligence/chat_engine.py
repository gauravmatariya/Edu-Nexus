import time
import uuid
import asyncio
import logging
from typing import AsyncGenerator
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

logger = logging.getLogger(__name__)

# ── Step 4: DataAgent integration ─────────────────────────────────────────
# Imported lazily to avoid circular imports and startup failures
_data_agent_instance = None

def _get_data_agent():
    global _data_agent_instance
    if _data_agent_instance is None:
        try:
            from app.services.agents.data_agent import DataAgent
            _data_agent_instance = DataAgent()
        except Exception as e:
            logger.warning("[ChatEngine] DataAgent unavailable: %s", e)
            return None
    return _data_agent_instance


# ── Intent keywords that trigger data grounding ───────────────────────────
_DATA_INTENT_KEYWORDS = {
    "submission", "submit", "incomplete", "pending", "record", "module",
    "form", "faculty", "kitne", "how many", "show", "list", "dikhao",
    "batao", "count", "total", "status", "year", "institute", "college",
    "mera", "mere", "academic", "semester",
}

def _should_use_data_agent(message: str) -> bool:
    """Heuristic: returns True if the message likely needs real data."""
    lower = message.lower()
    return any(kw in lower for kw in _DATA_INTENT_KEYWORDS)


class ChatEngine:
    """Manages chat sessions, history, and real-time streaming."""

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

        sources = []

        # ── Step 4: Data grounding via DataAgent ──────────────────────────
        grounding_context = None
        if _should_use_data_agent(request.message):
            data_agent = _get_data_agent()
            if data_agent:
                try:
                    # Build minimal agent_context from ChatRequest
                    agent_context = {
                        "user": {
                            "id":          request.context.user_id,
                            "role":        getattr(request.context, "role", "faculty"),
                            "instituteId": request.context.institute_id,
                            "department":  getattr(request.context, "department", ""),
                        },
                        "capabilities": {
                            "canReadData":      True,
                            "canWriteData":     False,
                            "canGenerateFiles": False,
                            "canViewAnalytics": True,
                        },
                        "location": {},
                    }

                    data_result = await data_agent.run(
                        intent       = "DATA_QUERY",
                        user_prompt  = request.message,
                        agent_context = agent_context,
                    )

                    if data_result.has_data:
                        grounding_context = data_result.grounding_context
                        logger.info(
                            "[ChatEngine] DataAgent grounding injected for user=%s",
                            request.context.user_id,
                        )

                except Exception as e:
                    # DataAgent failure is non-blocking — continue without grounding
                    logger.warning("[ChatEngine] DataAgent error (non-fatal): %s", e)

        # ── Generate response (grounded or direct) ────────────────────────
        response_text = await self.reasoning.chat_completion(
            message=request.message,
            context=request.context,
            history=session.messages,
            sources=sources,
            grounding_context=grounding_context,  # Injected into system prompt
        )

        # Log action to governance engine (non-blocking)
        asyncio.create_task(GovernanceEngine.log_action(
            action="chat_completion",
            user_id=request.context.user_id,
            institute_id=request.context.institute_id,
            details={
                "message": request.message,
                "response_length": len(response_text),
                "data_grounded": grounding_context is not None,
            },
            severity="Info"
        ))

        assistant_msg = ChatMessage(role="assistant", content=response_text, sources=sources)
        session.messages.append(assistant_msg)

        await self.save_session(session)
        return response_text

    async def stream_response(self, request: ChatRequest) -> AsyncGenerator[str, None]:
        """
        Simulates an SSE streaming response.
        Since the underlying OpenRouter wrapper in this backend may not support streaming out-of-the-box,
        we fetch the full response and stream it back in chunks.
        """
        response_text = await self.process_message(request)

        # Stream the text in chunks
        chunk_size = 15
        for i in range(0, len(response_text), chunk_size):
            chunk = response_text[i:i+chunk_size]
            yield f"data: {chunk}\n\n"
            await asyncio.sleep(0.05)

        yield "data: [DONE]\n\n"

