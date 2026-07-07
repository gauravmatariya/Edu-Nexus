const { serviceLocator } = require("./ServiceLocator");
const { configurationManager } = require("./ConfigurationManager");
const { eventSystem } = require("./EventSystem");
const { ExtensionRegistry } = require("./ExtensionRegistry");
const { aiCopilotLogger } = require("../utils/AICopilotLogger");

class ModuleRegistration {
  static initialize() {
    aiCopilotLogger.write('ai_copilot_bootstrap', { status: 'starting' });
    
    // Register core infrastructure
    serviceLocator.register('config', configurationManager);
    serviceLocator.register('events', eventSystem);
    serviceLocator.register('logger', aiCopilotLogger);

    // Initialize extension registry
    const extensionRegistry = new ExtensionRegistry(serviceLocator, eventSystem, configurationManager);
    serviceLocator.register('extensionRegistry', extensionRegistry);

    // Services will be registered here as they are loaded
    
    aiCopilotLogger.write('ai_copilot_bootstrap', { status: 'complete' });
  }
}

module.exports = { ModuleRegistration };
