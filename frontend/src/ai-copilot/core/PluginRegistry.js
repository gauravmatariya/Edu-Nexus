import { eventSystem } from "./EventSystem";
import { configurationManager } from "./ConfigurationManager";

export class PluginRegistry {
  constructor(eventSystem, configurationManager) {
    this.plugins = new Map();
    this.eventSystem = eventSystem;
    this.configurationManager = configurationManager;
  }

  register(plugin) {
    if (this.plugins.has(plugin.name)) {
      throw new Error(`Plugin ${plugin.name} is already registered.`);
    }
    plugin.initialize?.(this.eventSystem, this.configurationManager);
    this.plugins.set(plugin.name, plugin);
  }

  getPlugin(name) {
    return this.plugins.get(name);
  }

  getAllPlugins() {
    return Array.from(this.plugins.values());
  }
}

export const pluginRegistry = new PluginRegistry(eventSystem, configurationManager);
export default pluginRegistry;
