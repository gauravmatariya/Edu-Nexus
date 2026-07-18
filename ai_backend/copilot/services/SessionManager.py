class SessionManager:
  def __init__(self, ):
    self.sessions = new Map();

  def createSession(self, userId):
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const session = { id: sessionId, userId, createdAt: new Date() };
    self.sessions.set(sessionId, session);
    return session;

  def getSession(self, sessionId):
    return self.sessions.get(sessionId);

  def destroySession(self, sessionId):
    self.sessions.delete(sessionId);


# module.exports removed{ SessionManager };
