const { AI_COPILOT_EVENT_NAMES } = require("../config/constants");

class AICopilotLogger {
  constructor(options = {}) {
    this.enabled = Boolean(options.enabled);
    this.sink = typeof options.sink === "function" ? options.sink : null;
  }

  info(payload) {
    this.write("info", payload);
  }

  warn(payload) {
    this.write("warn", payload);
  }

  debug(payload) {
    this.write("debug", payload);
  }

  chat(payload) {
    this.write(AI_COPILOT_EVENT_NAMES.chat, payload);
  }

  responseTime(payload) {
    this.write(AI_COPILOT_EVENT_NAMES.responseTime, payload);
  }

  error(payload) {
    this.write(AI_COPILOT_EVENT_NAMES.error, payload);
  }

  usage(payload) {
    this.write(AI_COPILOT_EVENT_NAMES.usage, payload);
  }

  write(eventName, payload) {
    if (!this.enabled || !this.sink) return;
    this.sink({ eventName, payload, timestamp: new Date().toISOString() });
  }
}

const aiCopilotLogger = new AICopilotLogger({ enabled: false });

module.exports = { AICopilotLogger, aiCopilotLogger };
