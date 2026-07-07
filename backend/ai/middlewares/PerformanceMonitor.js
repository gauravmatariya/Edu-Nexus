const { aiCopilotLogger } = require("../utils/AICopilotLogger");

const performanceMonitor = (req, res, next) => {
  const start = process.hrtime();

  res.on('finish', () => {
    const diff = process.hrtime(start);
    const timeInMs = (diff[0] * 1e3) + (diff[1] * 1e-6);

    aiCopilotLogger.responseTime({
      path: req.path,
      method: req.method,
      timeMs: timeInMs,
      statusCode: res.statusCode
    });
  });

  next();
};

module.exports = { performanceMonitor };
