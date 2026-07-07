const { AIConfig } = require("../config/AIConfig");
const { AI_COPILOT_FEATURE_FLAGS } = require("../config/FeatureFlags");
const environment = require("../config/environment");

class ConfigurationManager {
  constructor() {
    this.config = { ...AIConfig };
    this.flags = { ...AI_COPILOT_FEATURE_FLAGS };
    this.env = { ...environment };
  }

  get(key) {
    return this.config[key];
  }

  getFlag(key) {
    return this.flags[key];
  }

  getEnv(key) {
    return this.env[key];
  }
}

const configurationManager = new ConfigurationManager();

module.exports = { ConfigurationManager, configurationManager };
