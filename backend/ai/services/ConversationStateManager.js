class ConversationStateManager {
  constructor() {
    this.conversations = new Map();
  }

  addMessage(sessionId, message) {
    if (!this.conversations.has(sessionId)) {
      this.conversations.set(sessionId, []);
    }
    this.conversations.get(sessionId).push(message);
  }

  getHistory(sessionId) {
    return this.conversations.get(sessionId) || [];
  }
}

module.exports = { ConversationStateManager };
