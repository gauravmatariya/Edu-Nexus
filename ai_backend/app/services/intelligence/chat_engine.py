import time
import uuid
import asyncio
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
        
        # In a full implementation, we would query the vector store for semantic sources here.
        # sources = await SemanticSearchEngine.search(request.message, request.context.institute_id)
        sources = []

        response_text = await self.reasoning.chat_completion(
            message=request.message,
            context=request.context,
            history=session.messages,
            sources=sources,
        )
        
        # Log action to governance engine (non-blocking)
        asyncio.create_task(GovernanceEngine.log_action(
            action="chat_completion",
            user_id=request.context.user_id,
            institute_id=request.context.institute_id,
            details={"message": request.message, "response_length": len(response_text)},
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
