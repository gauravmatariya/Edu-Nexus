# import  AI_COPILOT_EVENT_NAMES  from "../config/constants"

class AICopilotLogger:
  def __init__(self, options = {}):
    self.enabled = Boolean(options.enabled);
    self.sink = typeof options.sink === "function" ? options.sink : None;

  def info(self, payload):
    self.write("info", payload);

  def warn(self, payload):
    self.write("warn", payload);

  def debug(self, payload):
    self.write("debug", payload);

  def chat(self, payload):
    self.write(AI_COPILOT_EVENT_NAMES.chat, payload);

  def responseTime(self, payload):
    self.write(AI_COPILOT_EVENT_NAMES.responseTime, payload);

  def error(self, payload):
    self.write(AI_COPILOT_EVENT_NAMES.error, payload);

  def usage(self, payload):
    self.write(AI_COPILOT_EVENT_NAMES.usage, payload);

  def write(self, eventName, payload):
    if (!self.enabled || !self.sink) return;
    self.sink({ eventName, payload, timestamp: new Date().toISOString() });


const aiCopilotLogger = new AICopilotLogger({ enabled: False });

# module.exports removed{ AICopilotLogger, aiCopilotLogger };
