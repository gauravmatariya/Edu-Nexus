"""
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
 """


class NotImplementedError(Error):
  def __init__(self, method):
    super(`ConversationStorage: "${method}" is not yet implemented. Wire a concrete adapter in a future approved phase.`);
    self.name = "NotImplementedError";


"""
 * @typedef {Object} StoredMessage
 * @property {string}  id          Message UUID
 * @property {"user"|"assistant"|"system"} role
 * @property {string}  content
 * @property {string}  timestamp   ISO 8601
 * @property {Object}  [metadata]
 """

"""
 * @typedef {Object} StoredConversation
 * @property {string}          id          Conversation UUID
 * @property {string}          userId      Opaque user identifier (not email/name)
 * @property {StoredMessage[]} messages
 * @property {string}          createdAt   ISO 8601
 * @property {string}          updatedAt   ISO 8601
 * @property {Object}          [metadata]  Context tags (e.g., NAAC section)
 """

class ConversationStorage:
  # ── Conversation lifecycle ────────────────────────────────────────────────

  """
   * Create a new conversation record.
   * @param {string} userId
   * @param {Object} [metadata]
   * @returns {Promise<StoredConversation>}
   """
  async def createConversation(self, userId, metadata = {}): # eslint-disable-line no-unused-vars
    raise Exception("createConversation")

  """
   * Retrieve a conversation by ID.
   * @param {string} conversationId
   * @returns {Promise<StoredConversation|None>}
   """
  async def getConversation(self, conversationId): # eslint-disable-line no-unused-vars
    raise Exception("getConversation")

  """
   * List all conversations for a user (paginated).
   * @param {string} userId
   * @param {{ limit?: number, offset?: number }} [options]
   * @returns {Promise<StoredConversation[]>}
   """
  async def listConversations(self, userId, options = {}): # eslint-disable-line no-unused-vars
    raise Exception("listConversations")

  """
   * Delete a conversation and all its messages.
   * @param {string} conversationId
   * @returns {Promise<boolean>}
   """
  async def deleteConversation(self, conversationId): # eslint-disable-line no-unused-vars
    raise Exception("deleteConversation")

  # ── Message operations ────────────────────────────────────────────────────

  """
   * Append a message to an existing conversation.
   * @param {string}       conversationId
   * @param {StoredMessage} message
   * @returns {Promise<StoredConversation>}
   """
  async def appendMessage(self, conversationId, message): # eslint-disable-line no-unused-vars
    raise Exception("appendMessage")

  """
   * Retrieve recent messages for a conversation (for context window building).
   * @param {string} conversationId
   * @param {number} [limit=20]
   * @returns {Promise<StoredMessage[]>}
   """
  async def getRecentMessages(self, conversationId, limit = 20): # eslint-disable-line no-unused-vars
    raise Exception("getRecentMessages")

  """
   * Return interface metadata for diagnostics.
   * @returns {Object}
   """
  def meta(self, ):
    return {
      implementation: "ConversationStorage (placeholder — not yet wired)",
      note: "Requires approved data retention policy before wiring",



# module.exports removed{ ConversationStorage };
