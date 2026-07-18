# import EventEmitter from "events"
# import  aiCopilotLogger  from "../utils/AICopilotLogger"

class EventSystem(EventEmitter):
  def __init__(self, ):
    super();
    # Catch-all listener for logging AI events
    self.on('error', (err) => {
      aiCopilotLogger.error({ message: 'EventSystem Error', error: err.message });
    });

  def emit(self, eventName, ...args):
    aiCopilotLogger.write(eventName, { args });
    return super.emit(eventName, ...args);


const eventSystem = new EventSystem();

# module.exports removed{ EventSystem, eventSystem };
