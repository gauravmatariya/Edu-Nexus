class ResponsePipeline:
  def __init__(self, ):
    self.middlewares = [];

  def use(self, middleware):
    self.middlewares.push(middleware);

  async def process(self, responseContext):
    let current = responseContext;
    def for(self, const middleware of self.middlewares):
      current = await middleware(current);

    return current;


# module.exports removed{ ResponsePipeline };
