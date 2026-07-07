class ExtensionRegistry {
  constructor(serviceLocator, eventSystem, configurationManager) {
    this.plugins = new Map();
    this.serviceLocator = serviceLocator;
    this.eventSystem = eventSystem;
    this.configurationManager = configurationManager;
  }

  async register(plugin) {
    if (this.plugins.has(plugin.name)) {
      throw new Error(`Plugin ${plugin.name} is already registered.`);
    }
    await plugin.initialize(this.serviceLocator, this.eventSystem, this.configurationManager);
    this.plugins.set(plugin.name, plugin);
  }

  getPlugin(name) {
    return this.plugins.get(name);
  }

  getAllPlugins() {
    return Array.from(this.plugins.values());
  }
}

module.exports = { ExtensionRegistry };
