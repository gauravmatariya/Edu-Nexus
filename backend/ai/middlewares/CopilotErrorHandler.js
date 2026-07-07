const { aiCopilotLogger } = require("../utils/AICopilotLogger");

const copilotErrorHandler = (err, req, res, next) => {
  aiCopilotLogger.error({
    message: "AI Copilot Request Error",
    path: req.path,
    error: err.message,
    stack: err.stack,
  });

  const statusCode = err.status || 500;
  const errorResponse = {
    error: "Copilot Service Error",
    message: statusCode === 500 ? "An internal error occurred in the AI Copilot." : err.message,
  };

  res.status(statusCode).json(errorResponse);
};

module.exports = { copilotErrorHandler };
