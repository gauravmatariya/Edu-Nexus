const AI_COPILOT_ENVIRONMENT_KEYS = Object.freeze({
  enabled: "AI_COPILOT_ENABLED",
  provider: "AI_COPILOT_PROVIDER",
  apiBaseUrl: "AI_COPILOT_API_BASE_URL",
  telemetryEnabled: "AI_COPILOT_TELEMETRY_ENABLED",
});

const AI_COPILOT_ENVIRONMENT_PLACEHOLDERS = Object.freeze({
  enabled: false,
  provider: null,
  apiBaseUrl: null,
  telemetryEnabled: false,
});

module.exports = {
  AI_COPILOT_ENVIRONMENT_KEYS,
  AI_COPILOT_ENVIRONMENT_PLACEHOLDERS,
};
