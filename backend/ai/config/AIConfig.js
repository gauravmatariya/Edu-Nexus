const { AI_COPILOT_FEATURE_FLAGS } = require("./FeatureFlags");

const AIConfig = Object.freeze({
  moduleId: "ai-naac-copilot",
  displayName: "AI NAAC Copilot",
  enabled: AI_COPILOT_FEATURE_FLAGS.copilotEnabled,
  provider: null,
  apiBaseUrl: null,
  requestTimeoutMs: null,
  maxContextDocuments: null,
});

module.exports = { AIConfig };
