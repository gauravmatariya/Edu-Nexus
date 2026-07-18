# import  AIConfig  from "../config/AIConfig"
# import  AI_COPILOT_FEATURE_FLAGS  from "../config/FeatureFlags"
# import environment from "../config/environment"

class ConfigurationManager:
  def __init__(self, ):
    self.config = { ...AIConfig };
    self.flags = { ...AI_COPILOT_FEATURE_FLAGS };
    self.env = { ...environment };

  def get(self, key):
    return self.config[key];

  def getFlag(self, key):
    return self.flags[key];

  def getEnv(self, key):
    return self.env[key];


const configurationManager = new ConfigurationManager();

# module.exports removed{ ConfigurationManager, configurationManager };
