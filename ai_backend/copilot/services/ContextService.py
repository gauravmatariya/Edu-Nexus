class ContextService:
  def __init__(self, ):
    self.contextData = new Map();

  def setContext(self, sessionId, data):
    self.contextData.set(sessionId, data);

  def getContext(self, sessionId):
    return self.contextData.get(sessionId) || None;


# module.exports removed{ ContextService };
