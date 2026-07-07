import { AI_COPILOT_FEATURE_FLAGS } from "./featureFlags";

export const AI_COPILOT_CONFIG = Object.freeze({
  moduleId: "ai-naac-copilot",
  displayName: "AI NAAC Copilot",
  enabled: AI_COPILOT_FEATURE_FLAGS.copilotEnabled,
  apiBasePath: null,
  requestTimeoutMs: null,
  maxMessagesPerSession: null,
  maxContextDocuments: null,
});

export default AI_COPILOT_CONFIG;
