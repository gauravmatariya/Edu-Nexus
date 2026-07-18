# import  AI_COPILOT_FEATURE_FLAGS  from "./FeatureFlags"

const AIConfig = Object.freeze({
  moduleId: "ai-naac-copilot",
  displayName: "AI NAAC Copilot",
  enabled: AI_COPILOT_FEATURE_FLAGS.copilotEnabled,
  provider: None,
  apiBaseUrl: None,
  requestTimeoutMs: None,
  maxContextDocuments: None,
});

# module.exports removed{ AIConfig };
