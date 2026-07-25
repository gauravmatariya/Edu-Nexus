const logger = require("../utils/logger");

const errorHandler = (err, req, res, next) => {
  let error = { ...err };
  error.message = err.message;
  
  if (!err.isOperational) {
    // Log unexpected errors heavily
    logger.error("🚨 UNEXPECTED ERROR: %o", err);
  } else {
    // Log expected operational errors
    logger.warn(`Operational Error: ${err.message}`);
  }

  const statusCode = err.statusCode || err.status || 500;
  const errorResponse = {
    error: statusCode === 500 && process.env.NODE_ENV === "production" ? "Internal Server Error" : error.type || "Error",
    details: process.env.NODE_ENV === "production" && !err.isOperational ? "Something went wrong!" : error.message,
  };

  if (process.env.NODE_ENV !== "production") {
    errorResponse.stack = err.stack;
  }

  res.status(statusCode).json(errorResponse);
};

module.exports = errorHandler;
