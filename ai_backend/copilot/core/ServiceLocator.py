class ServiceLocator:
  def __init__(self, ):
    self.services = new Map();

  def register(self, name, instance):
    self.services.set(name, instance);

  def resolve(self, name):
    def if(self, !self.services.has(name)):
      raise Exception(`Service ${name} not found in ServiceLocator`)

    return self.services.get(name);

  def clear(self, ):
    self.services.clear();


const serviceLocator = new ServiceLocator();

# module.exports removed{ ServiceLocator, serviceLocator };
