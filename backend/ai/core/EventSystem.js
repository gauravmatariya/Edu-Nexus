const EventEmitter = require("events");
const { aiCopilotLogger } = require("../utils/AICopilotLogger");

class EventSystem extends EventEmitter {
  constructor() {
    super();
    // Catch-all listener for logging AI events
    this.on('error', (err) => {
      aiCopilotLogger.error({ message: 'EventSystem Error', error: err.message });
    });
  }

  emit(eventName, ...args) {
    aiCopilotLogger.write(eventName, { args });
    return super.emit(eventName, ...args);
  }
}

const eventSystem = new EventSystem();

module.exports = { EventSystem, eventSystem };
