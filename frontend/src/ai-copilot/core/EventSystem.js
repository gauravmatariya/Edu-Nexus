import { aiCopilotLogger } from "../utils/AICopilotLogger";

class EventSystem {
  constructor() {
    this.listeners = new Map();
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(callback);
    }
  }

  emit(event, payload) {
    aiCopilotLogger.write(event, payload);
    if (this.listeners.has(event)) {
      for (const callback of this.listeners.get(event)) {
        try {
          callback(payload);
        } catch (error) {
          aiCopilotLogger.error({ message: `Error in event listener for ${event}`, error });
        }
      }
    }
  }
}

export const eventSystem = new EventSystem();
export default eventSystem;
