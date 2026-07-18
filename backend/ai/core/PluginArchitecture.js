class CopilotPlugin {
  constructor(name, version) {
    this.name = name;
    this.version = version;
    this.initialized = false;
  }

  async initialize() {
    // To be implemented by specific plugins
    this.initialized = true;
  }

}

module.exports = { CopilotPlugin };
