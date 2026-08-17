"""
app/services/memory/summarizer.py — Step 9: ConversationSummarizer

Automatically summarizes long conversations into a bounded context block.

Strategy:
  - Triggered when message count exceeds SUMMARY_TRIGGER_THRESHOLD since last summary
  - Uses a bounded LLM call (not the full conversation)
  - Summarizes: objective, decisions, output preferences, unresolved items
  - Does NOT store internal chain-of-thought or sensitive content
  - Stores summary back to agent_session.summary

Security:
  - Never summarizes secrets, credentials, or API keys
  - Summary is factual context, not hidden reasoning
  - Summary is user-scoped via session's user_id
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger("ai_backend.memory.summarizer")


# ── Example summary output ────────────────────────────────────────────────────
#
# "User is working on the Research module for academic year 2026-27.
#  Decided to export final form in Excel format. Incomplete records check
#  was requested but not yet completed. No unresolved items."
#
# Factual. Non-sensitive. Helpful for continuity.
# ─────────────────────────────────────────────────────────────────────────────

SUMMARY_TRIGGER_THRESHOLD = 10  # Trigger summarization after this many new messages
MAX_MESSAGES_FOR_SUMMARY  = 20  # Send last N messages to summarizer (bounded)


CONVERSATION_SUMMARIZER_PROMPT = """You are summarizing a conversation between a faculty member and EduNexus AI Copilot.

Create a concise factual summary that captures:
1. Current objective (what the user is trying to accomplish)
2. Key decisions made (e.g., output format, module chosen, academic year)
3. Useful working context (e.g., which form/module, which records)
4. Any unresolved items or pending actions
5. Output/format preferences explicitly stated

Rules:
- Write in third person: "User is working on..."
- Keep it under 3 sentences total
- Include ONLY factual, non-sensitive information
- Do NOT include: passwords, tokens, API keys, personal credentials
- Do NOT include: internal AI reasoning, chain-of-thought
- Do NOT include: guesses or inferences about the user
- If no meaningful context exists, return: "No significant context to summarize."

CONVERSATION:
{conversation_text}

PREVIOUS SUMMARY (if any):
{previous_summary}

Write a new concise factual summary:"""


class ConversationSummarizer:
    """
    Summarizes long conversations to keep context bounded.

    Called asynchronously after a message is processed — non-blocking.
    On failure, the chat continues normally (summary is non-critical).
    """

    def __init__(self):
        self._ai_manager = None  # Lazy loaded

    def _get_ai_manager(self):
        if self._ai_manager is None:
            try:
                from app.services.ai.manager import ai_manager
                self._ai_manager = ai_manager
            except Exception as e:
                logger.warning("[Summarizer] AI manager unavailable: %s", e)
        return self._ai_manager

    async def should_summarize(
        self,
        message_count:      int,
        last_summarized_at_count: int,
    ) -> bool:
        """
        Determine if summarization should be triggered.
        Summarizes when new messages since last summary >= threshold.
        """
        new_messages = message_count - last_summarized_at_count
        return new_messages >= SUMMARY_TRIGGER_THRESHOLD

    async def summarize(
        self,
        messages:         List[Dict[str, Any]],
        previous_summary: Optional[str] = None,
        max_messages:     int = MAX_MESSAGES_FOR_SUMMARY,
    ) -> Optional[str]:
        """
        Generate a bounded conversation summary.

        Args:
            messages: Recent conversation messages (role, content)
            previous_summary: Existing summary to update/merge
            max_messages: Max messages to include in summary input

        Returns:
            Summary string, or None on failure (chat continues normally)
        """
        ai = self._get_ai_manager()
        if not ai:
            return None

        # Take only the last N messages to keep input bounded
        recent = messages[-max_messages:]
        if not recent:
            return None

        # Build conversation text — exclude system messages
        lines = []
        for msg in recent:
            role    = msg.get("role", "")
            content = msg.get("content", "")
            if role in ("user", "assistant") and content:
                # Truncate each message to prevent huge inputs
                lines.append(f"{role.capitalize()}: {content[:500]}")

        if not lines:
            return None

        conversation_text = "\n".join(lines)
        prev = previous_summary or "None"

        prompt = CONVERSATION_SUMMARIZER_PROMPT.format(
            conversation_text=conversation_text,
            previous_summary=prev,
        )

        try:
            summary = await ai.chat_completion(
                system_prompt="You are a factual conversation summarizer. Be concise and accurate.",
                user_message=prompt,
            )

            # Validate summary is not empty or a refusal
            if not summary or len(summary.strip()) < 10:
                return None

            # Hard length cap
            summary = summary.strip()[:1000]

            logger.info("[Summarizer] Generated summary (%d chars) from %d messages",
                        len(summary), len(recent))
            return summary

        except Exception as e:
            logger.warning("[Summarizer] Summarization failed (non-fatal): %s", e)
            return None

    async def maybe_summarize_session(
        self,
        session_doc:   Dict[str, Any],
        db,
        collection:    str = "agent_sessions",
    ) -> bool:
        """
        Check if session needs summarization and do it.
        Designed to be called as an async background task.
        Updates the session document in MongoDB if summary is generated.

        Returns True if summary was generated and saved.
        """
        user_id   = session_doc.get("userId") or session_doc.get("user_id")
        conv_id   = session_doc.get("conversationId") or session_doc.get("conversation_id")
        messages  = session_doc.get("messages", [])
        prev_sum  = session_doc.get("summary")
        msg_count = len(messages)
        last_summ_count = session_doc.get("lastSummarizedAtCount", 0)

        if not user_id or not conv_id:
            return False

        if not await self.should_summarize(msg_count, last_summ_count):
            return False

        new_summary = await self.summarize(messages, prev_sum)
        if not new_summary:
            return False

        try:
            # Update session — always verify ownership (conversationId + userId)
            await db[collection].update_one(
                {"conversationId": conv_id, "userId": user_id},  # Ownership verified
                {
                    "$set": {
                        "summary":                new_summary,
                        "lastSummarizedAtCount":  msg_count,
                    }
                }
            )
            logger.info(
                "[Summarizer] Session %s summarized (%d msgs)", conv_id[:8], msg_count
            )
            return True
        except Exception as e:
            logger.warning("[Summarizer] Failed to save summary (non-fatal): %s", e)
            return False


# ── Singleton ─────────────────────────────────────────────────────────────────
conversation_summarizer = ConversationSummarizer()
