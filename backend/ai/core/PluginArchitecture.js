class CopilotPlugin {
  constructor(name, version) {
    this.name = name;
    this.version = version;
    this.initialized = false;
  }

  async initialize(serviceLocator, eventSystem, configurationManager) {
    // To be implemented by specific plugins
    this.initialized = true;
  }

  async execute(context, input) {
    // To be implemented by specific plugins
    throw new Error("Plugin must implement execute()");
  }
}

module.exports = { CopilotPlugin };
