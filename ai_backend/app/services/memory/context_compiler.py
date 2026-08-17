"""
app/services/memory/context_compiler.py — Step 9: ContextCompiler

Assembles a bounded, prioritized agent context from all sources.

Priority order (enforced programmatically — not by LLM):
  1. live_context        — live authenticated system state (HIGHEST, never overridden)
  2. current_instruction — what the user said RIGHT NOW
  3. knowledge/RAG       — Step 5 knowledge base
  4. approved_memory     — explicit preferences (HIGH confidence)
  5. recent_messages     — last N conversation messages
  6. conversation_summary — compressed prior history
  7. historical_preference — MEDIUM/LOW confidence memories
  8. inference           — LOW confidence inferred context

Context Budget (enforced hard limits):
  max_recent_messages: 10
  max_memories:        5
  max_rag_chunks:      5
  max_total_tokens:    ~3000 (approximate character-based estimate)

Memory is labeled as advisory/non-authoritative data.
It is NEVER injected as a system instruction or elevated privilege.

Security:
  - live_context (InstitutionalContext) is always included unchanged
  - Memory section is clearly labeled [ADVISORY MEMORY]
  - Current instruction override note is always present when memory is injected
  - Failure falls back to live_context + messages only — chat continues
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from app.schemas.intelligence_schemas import InstitutionalContext, ChatMessage
from app.services.memory.models import (
    CompiledContext,
    ContextBudget,
    MemoryType,
    PersonalizationHints,
    UserMemoryRecord,
)
from app.services.memory.retriever import memory_retriever
from app.services.memory.personalization import personalization_engine

logger = logging.getLogger("ai_backend.memory.context_compiler")

# Approximate tokens per character (rough estimate for budget tracking)
CHARS_PER_TOKEN = 4


class ContextCompiler:
    """
    The heart of Step 9 — assembles a bounded, prioritized context for every AI call.

    Replaces the ad-hoc `history[-5:]` approach in reasoning_engine.py with
    a structured, memory-aware, budget-enforced context assembly.
    """

    async def build(
        self,
        *,
        user_goal:          str,
        live_context:       InstitutionalContext,
        session_messages:   List[ChatMessage],
        session_summary:    Optional[str] = None,
        live_grounding:     str = "",
        knowledge_context:  str = "",
        budget:             Optional[ContextBudget] = None,
    ) -> CompiledContext:
        """
        Build a complete, bounded context for an AI call.

        Args:
            user_goal:         The current user message/goal
            live_context:      Live InstitutionalContext (authenticated, trusted)
            session_messages:  All conversation messages so far
            session_summary:   Conversation summary (if exists)
            live_grounding:    Live data from DataAgent
            knowledge_context: Knowledge from KnowledgeAgent (RAG)
            budget:            Context budget (uses defaults if not provided)

        Returns:
            CompiledContext with all sections assembled and budget tracked
        """
        if budget is None:
            budget = ContextBudget()

        compiled = CompiledContext()
        compiled.budget_used = {}

        user_id      = live_context.user_id
        institute_id = live_context.institute_id

        # ── SECTION 1: Live Trusted Context (ALWAYS included, NEVER overridden) ──
        try:
            live_block = self._build_live_context_block(live_context, live_grounding, knowledge_context)
            compiled.live_context_block = live_block
            budget.used_tokens += len(live_block) // CHARS_PER_TOKEN
        except Exception as e:
            logger.warning("[ContextCompiler] Live context block failed: %s", e)
            compiled.live_context_block = f"[Live context: user={user_id} institute={institute_id}]"

        # ── SECTION 2: Conversation Summary ──────────────────────────────────────
        if session_summary and budget.has_token_budget():
            compiled.conversation_summary = session_summary[:500]  # Hard cap
            budget.used_tokens += len(session_summary) // CHARS_PER_TOKEN

        # ── SECTION 3: Recent Messages (bounded by budget) ───────────────────────
        try:
            recent_block = self._build_recent_messages_block(
                session_messages, budget
            )
            compiled.recent_messages_block = recent_block
        except Exception as e:
            logger.warning("[ContextCompiler] Recent messages block failed: %s", e)

        # ── SECTION 4: Memory Retrieval (only when budget allows) ────────────────
        memory_ids_used = []
        try:
            if budget.can_add_memory() and budget.has_token_budget():
                memories = await memory_retriever.retrieve_for_task(
                    user_id=user_id,
                    institute_id=institute_id,
                    task_text=user_goal,
                    max_memories=budget.max_memories,
                )

                if memories:
                    memory_block = memory_retriever.build_memory_block(
                        memories=memories,
                        current_instruction=user_goal,
                    )
                    compiled.memory_block = memory_block
                    memory_ids_used = [m.memory_id for m in memories]
                    compiled.memory_ids_used = memory_ids_used
                    budget.used_memories = len(memories)
                    budget.used_tokens += len(memory_block) // CHARS_PER_TOKEN

        except Exception as e:
            logger.warning("[ContextCompiler] Memory retrieval failed (non-fatal, continuing): %s", e)
            # Memory failure does NOT stop the chat

        # ── SECTION 5: Personalization Hints ────────────────────────────────────
        try:
            hints = await personalization_engine.get_hints(user_id, institute_id)
            if hints.to_context_block():
                compiled.personalization_block = hints.to_context_block()
                budget.used_tokens += len(compiled.personalization_block) // CHARS_PER_TOKEN

                # Build transparency note (only when memory materially affects response)
                applied_format = personalization_engine.apply_to_artifact_request(
                    hints, user_goal
                )
                note = personalization_engine.build_transparency_note(
                    hints, applied_format, user_goal
                )
                compiled.memory_transparency = note

        except Exception as e:
            logger.warning("[ContextCompiler] Personalization hints failed (non-fatal): %s", e)

        # ── Budget Summary ────────────────────────────────────────────────────────
        compiled.budget_used = budget.remaining_summary()

        logger.info(
            "[ContextCompiler] Built context for user=%s | messages=%d memories=%d tokens≈%d",
            user_id[:8],
            budget.used_messages,
            budget.used_memories,
            budget.used_tokens,
        )

        return compiled

    def _build_live_context_block(
        self,
        context:       InstitutionalContext,
        live_grounding:  str,
        knowledge_context: str,
    ) -> str:
        """
        Build the live trusted context block.

        This is Section 1 — highest priority, always present.
        Contains authenticated user state, not memory.
        """
        sections = []

        # User identity (from authenticated session — not from memory)
        sections.append(
            f"LIVE AUTHENTICATED CONTEXT:\n"
            f"  User ID: {context.user_id}\n"
            f"  Role: {context.role}\n"
            f"  Institute: {context.institute_id}\n"
            f"  Department: {context.department or 'Not specified'}"
        )

        # Current workspace (if active) — live data, overrides any memory
        if context.workspace_state:
            ws = context.workspace_state
            sections.append(
                f"CURRENT MODULE (live — overrides any memory about module):\n"
                f"  Module ID: {ws.module_id}\n"
                f"  Status: {ws.status}\n"
                f"  Completion: {ws.completion_percentage}%"
            )

        # Live data from tools
        if live_grounding:
            sections.append(
                f"LIVE DATA (current authoritative state — overrides all memory):\n{live_grounding}"
            )

        # Knowledge/RAG context
        if knowledge_context:
            sections.append(
                f"KNOWLEDGE BASE (institutional knowledge — advisory):\n{knowledge_context}"
            )

        return "\n\n".join(sections)

    def _build_recent_messages_block(
        self,
        messages: List[ChatMessage],
        budget:   ContextBudget,
    ) -> str:
        """
        Build the recent conversation block (bounded by budget).
        Only user and assistant messages — no system messages.
        """
        if not messages:
            return ""

        # Take last N messages based on budget
        max_msgs = budget.max_recent_messages
        recent = [m for m in messages if m.role in ("user", "assistant")][-max_msgs:]

        lines = []
        for msg in recent:
            if budget.can_add_message() and budget.has_token_budget():
                content_preview = msg.content[:400]  # Per-message cap
                lines.append(f"{msg.role.capitalize()}: {content_preview}")
                budget.consume_message(approx_tokens=len(content_preview) // CHARS_PER_TOKEN)

        return "\n".join(lines) if lines else ""

    def build_for_simple_chat(
        self,
        context:     InstitutionalContext,
        messages:    List[ChatMessage],
        summary:     Optional[str] = None,
        max_history: int = 10,
    ) -> str:
        """
        Synchronous, lightweight context builder for simple chat turns.
        Does NOT retrieve memories — used as fallback when memory service is unavailable.
        """
        sections = []

        # Basic user context
        sections.append(
            f"User: {context.user_id} | Role: {context.role} | "
            f"Institute: {context.institute_id} | Dept: {context.department or 'N/A'}"
        )

        if context.workspace_state:
            ws = context.workspace_state
            sections.append(f"Active Module: {ws.module_id} ({ws.status})")

        if summary:
            sections.append(f"[Prior context]: {summary[:300]}")

        # Recent messages
        recent = [m for m in messages if m.role in ("user", "assistant")][-max_history:]
        if recent:
            history_lines = [
                f"{m.role.capitalize()}: {m.content[:300]}"
                for m in recent
            ]
            sections.append("\n".join(history_lines))

        return "\n\n".join(sections)


# ── Singleton ─────────────────────────────────────────────────────────────────
context_compiler = ContextCompiler()
