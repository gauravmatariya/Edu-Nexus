class ConversationStateManager:
  def __init__(self, ):
    self.conversations = new Map();

  def addMessage(self, sessionId, message):
    def if(self, !self.conversations.has(sessionId)):
      self.conversations.set(sessionId, []);

    self.conversations.get(sessionId).push(message);

  def getHistory(self, sessionId):
    return self.conversations.get(sessionId) || [];


# module.exports removed{ ConversationStateManager };
