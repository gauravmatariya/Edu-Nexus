class ResponsePipeline {
  constructor() {
    this.middlewares = [];
  }

  use(middleware) {
    this.middlewares.push(middleware);
  }

  async process(responseContext) {
    let current = responseContext;
    for (const middleware of this.middlewares) {
      current = await middleware(current);
    }
    return current;
  }
}

module.exports = { ResponsePipeline };
