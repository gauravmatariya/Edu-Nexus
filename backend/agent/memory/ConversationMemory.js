/**
 * agent/memory/ConversationMemory.js — User-Scoped Conversation Memory
 *
 * Provides a clean interface to store and retrieve conversation history.
 * ALL operations include userId to enforce user isolation.
 *
 * Interface:
 *   ConversationMemory.load(conversationId, userId)
 *   ConversationMemory.getRecentMessages(conversationId, userId, limit)
 *   ConversationMemory.appendMessage(conversationId, userId, role, content, meta)
 *   ConversationMemory.saveSession(session)
 *   ConversationMemory.clear(conversationId, userId)
 *
 * SECURITY: Every method that reads or writes a conversation MUST include
 *   the authenticated userId and verify ownership.
 */

"use strict";

const AgentSessionModel = require("../../models/AgentSession");
const { AgentErrors }   = require("../errors/AgentErrors");

class ConversationMemory {
  /**
   * Load or create a conversation session.
   * Always enforces userId ownership.
   *
   * @param {string|null} conversationId — null to create a new session
   * @param {object}      userContext    — { id, role, instituteId }
   * @returns {Promise<{ session, isNew }>}
   */
  static async load(conversationId, userContext) {
    try {
      const isNew = !conversationId;
      const session = await AgentSessionModel.getOrCreate(conversationId, userContext);
      return { session, conversationId: session.conversationId, isNew };
    } catch (err) {
      throw AgentErrors.create(
        AgentErrors.codes.MEMORY_LOAD_FAILED,
        `Failed to load conversation: ${err.message}`,
        { conversationId, userId: userContext?.id }
      );
    }
  }

  /**
   * Get recent messages for a conversation.
   * Verifies userId ownership before returning data.
   *
   * @param {string} conversationId
   * @param {string} userId           — MUST be authenticated user's ID
   * @param {number} [limit]
   * @returns {Promise<Array>}
   */
  static async getRecentMessages(conversationId, userId, limit) {
    if (!conversationId || !userId) return [];

    const session = await AgentSessionModel.findOwned(conversationId, userId);
    if (!session) return [];

    return session.getRecentMessages(limit);
  }

  /**
   * Get a summary string for the conversation (for long-context compression).
   *
   * @param {string} conversationId
   * @param {string} userId
   * @returns {Promise<string|null>}
   */
  static async getSummary(conversationId, userId) {
    if (!conversationId || !userId) return null;

    const session = await AgentSessionModel.findOwned(conversationId, userId);
    return session?.summary || null;
  }

  /**
   * Append a message to a conversation and persist.
   * Verifies userId ownership.
   *
   * @param {string} conversationId
   * @param {string} userId
   * @param {string} role    — "user" | "assistant" | "system"
   * @param {string} content
   * @param {object} [meta]  — { requestId, sources, intent }
   * @returns {Promise<void>}
   */
  static async appendMessage(conversationId, userId, role, content, meta = {}) {
    if (!conversationId || !userId) return;

    const session = await AgentSessionModel.findOwned(conversationId, userId);
    if (!session) return; // Session not found or not owned — silently skip

    session.appendMessage(role, content, meta);
    await session.save();
  }

  /**
   * Save (persist) an already-modified session document.
   * The caller is responsible for calling session.appendMessage() first.
   *
   * @param {Document} session — Mongoose document
   */
  static async saveSession(session) {
    if (!session) return;
    try {
      await session.save();
    } catch (err) {
      // Non-fatal — log but don't crash the request
      console.error("[ConversationMemory] Failed to save session:", err.message);
    }
  }

  /**
   * Clear all messages in a conversation.
   * Only the owning user can clear their own conversation.
   *
   * @param {string} conversationId
   * @param {string} userId
   */
  static async clear(conversationId, userId) {
    if (!conversationId || !userId) return;

    const session = await AgentSessionModel.findOwned(conversationId, userId);
    if (!session) {
      throw AgentErrors.create(
        AgentErrors.codes.SESSION_NOT_FOUND,
        `Session not found: ${conversationId} for user ${userId}`
      );
    }

    session.messages = [];
    session.summary  = null;
    await session.save();
  }

  /**
   * Format messages for LLM context injection.
   * Bounded to prevent context overflow.
   *
   * @param {Array}  messages — Raw message documents
   * @param {number} [limit]  — Max messages to include
   * @returns {Array<{role, content}>}
   */
  static formatForLLM(messages, limit) {
    const maxHistory = limit || parseInt(process.env.AGENT_MAX_HISTORY_MESSAGES, 10) || 20;
    return messages
      .slice(-maxHistory)
      .map(m => ({
        role:    m.role,
        content: m.content,
      }));
  }
}

module.exports = { ConversationMemory };
