const AppError = require("../utils/AppError");
const logger = require("../utils/logger");

const validate = (schema) => {
  return (req, res, next) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      // Replace req properties with validated and transformed data
      req.body = parsed.body;
      req.query = parsed.query;
      req.params = parsed.params;
      next();
    } catch (error) {
      logger.warn(`Validation Error: ${error.message}`);
      next(new AppError("Invalid input data: " + error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', '), 400));
    }
  };
};

module.exports = validate;
