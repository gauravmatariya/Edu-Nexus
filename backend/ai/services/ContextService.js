class ContextService {
  constructor() {
    this.contextData = new Map();
  }

  setContext(sessionId, data) {
    this.contextData.set(sessionId, data);
  }

  getContext(sessionId) {
    return this.contextData.get(sessionId) || null;
  }
}

module.exports = { ContextService };
