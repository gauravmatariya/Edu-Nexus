class ExtensionRegistry:
  def __init__(self, serviceLocator, eventSystem, configurationManager):
    self.plugins = new Map();
    self.serviceLocator = serviceLocator;
    self.eventSystem = eventSystem;
    self.configurationManager = configurationManager;

  async def register(self, plugin):
    def if(self, self.plugins.has(plugin.name)):
      raise Exception(`Plugin ${plugin.name} is already registered.`)

    await plugin.initialize(self.serviceLocator, self.eventSystem, self.configurationManager);
    self.plugins.set(plugin.name, plugin);

  def getPlugin(self, name):
    return self.plugins.get(name);

  def getAllPlugins(self, ):
    return Array.from(self.plugins.values());


# module.exports removed{ ExtensionRegistry };
