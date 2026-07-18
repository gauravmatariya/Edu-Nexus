class CopilotPlugin:
  def __init__(self, name, version):
    self.name = name;
    self.version = version;
    self.initialized = False;

  async def initialize(self, ):
    # To be implemented by specific plugins
    self.initialized = True;

# module.exports removed{ CopilotPlugin };
