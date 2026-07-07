import { AI_COPILOT_FEATURE_FLAGS } from "../config/featureFlags";
import { AI_COPILOT_DISPLAY_NAME, AI_COPILOT_MODULE_ID } from "../config/constants";

class ConfigurationManager {
  constructor() {
    this.flags = { ...AI_COPILOT_FEATURE_FLAGS };
    this.config = {
      moduleId: AI_COPILOT_MODULE_ID,
      displayName: AI_COPILOT_DISPLAY_NAME,
      enabled: this.flags.copilotEnabled,
    };
  }

  get(key) {
    return this.config[key];
  }

  getFlag(key) {
    return this.flags[key];
  }
}

export const configurationManager = new ConfigurationManager();
export default configurationManager;
