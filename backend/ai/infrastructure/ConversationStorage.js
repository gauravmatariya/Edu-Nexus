/**
 * ai/infrastructure/ConversationStorage.js
 *
 * Conversation Storage Interface.
 *
 * Defines the contract for persisting AI conversation history and metadata.
 * This is intentionally separate from ConversationStateManager (which handles
 * in-memory session state) — this interface covers durable, cross-session
 * persistence.
 *
 * CURRENT STATUS: Placeholder interface. No persistence is wired.
 * The in-memory ConversationStateManager in services/ handles transient state.
 *
 * When implemented, the concrete adapter will write to a MongoDB collection
 * (or other store) using the existing MongoClient, following the data
 * isolation patterns already established by the main application.
 *
 * NOTE: All conversation data must follow the data retention policy
 * defined in the approved phase before this interface is wired.
 */

"use strict";

class NotImplementedError extends Error {
  constructor(method) {
    super(`ConversationStorage: "${method}" is not yet implemented. Wire a concrete adapter in a future approved phase.`);
    this.name = "NotImplementedError";
  }
}

/**
 * @typedef {Object} StoredMessage
 * @property {string}  id          Message UUID
 * @property {"user"|"assistant"|"system"} role
 * @property {string}  content
 * @property {string}  timestamp   ISO 8601
 * @property {Object}  [metadata]
 */

/**
 * @typedef {Object} StoredConversation
 * @property {string}          id          Conversation UUID
 * @property {string}          userId      Opaque user identifier (not email/name)
 * @property {StoredMessage[]} messages
 * @property {string}          createdAt   ISO 8601
 * @property {string}          updatedAt   ISO 8601
 * @property {Object}          [metadata]  Context tags (e.g., NAAC section)
 */

class ConversationStorage {
  // ── Conversation lifecycle ────────────────────────────────────────────────

  /**
   * Create a new conversation record.
   * @param {string} userId
   * @param {Object} [metadata]
   * @returns {Promise<StoredConversation>}
   */
  async createConversation(userId, metadata = {}) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("createConversation");
  }

  /**
   * Retrieve a conversation by ID.
   * @param {string} conversationId
   * @returns {Promise<StoredConversation|null>}
   */
  async getConversation(conversationId) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("getConversation");
  }

  /**
   * List all conversations for a user (paginated).
   * @param {string} userId
   * @param {{ limit?: number, offset?: number }} [options]
   * @returns {Promise<StoredConversation[]>}
   */
  async listConversations(userId, options = {}) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("listConversations");
  }

  /**
   * Delete a conversation and all its messages.
   * @param {string} conversationId
   * @returns {Promise<boolean>}
   */
  async deleteConversation(conversationId) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("deleteConversation");
  }

  // ── Message operations ────────────────────────────────────────────────────

  /**
   * Append a message to an existing conversation.
   * @param {string}       conversationId
   * @param {StoredMessage} message
   * @returns {Promise<StoredConversation>}
   */
  async appendMessage(conversationId, message) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("appendMessage");
  }

  /**
   * Retrieve recent messages for a conversation (for context window building).
   * @param {string} conversationId
   * @param {number} [limit=20]
   * @returns {Promise<StoredMessage[]>}
   */
  async getRecentMessages(conversationId, limit = 20) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("getRecentMessages");
  }

  /**
   * Return interface metadata for diagnostics.
   * @returns {Object}
   */
  meta() {
    return {
      implementation: "ConversationStorage (placeholder — not yet wired)",
      note: "Requires approved data retention policy before wiring",
    };
  }
}

module.exports = { ConversationStorage };
