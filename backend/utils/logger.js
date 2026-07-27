/**
 * utils/logger.js — Structured enterprise logger.
 *
 * Features:
 *  - JSON-structured output with traceId, userId, service tags
 *  - Daily rotating file transport (14-day retention, 100MB max)
 *  - Slow request detection threshold
 *  - Log level per environment: debug → info → warn → error
 *
 * Usage:
 *   const logger = require("../utils/logger");
 *   logger.info("Message", { traceId, userId, durationMs });
 *   logger.warn("Slow query", { query, durationMs: 650 });
 *   logger.error("Unexpected error", { err, traceId });
 */

const winston  = require("winston");
const DailyRotateFile = require("winston-daily-rotate-file");
const path     = require("path");

const LOG_DIR  = path.join(__dirname, "..", "logs");
const NODE_ENV = process.env.NODE_ENV || "development";

// ── Log level per environment ─────────────────────────────────────────────
const LOG_LEVEL = {
  production:  "warn",
  staging:     "info",
  development: "debug",
  test:        "error",
}[NODE_ENV] || "info";

// ── JSON formatter with consistent fields ─────────────────────────────────
const jsonFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD'T'HH:mm:ss.SSS'Z'" }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.json()
);

// ── Human-readable dev format ─────────────────────────────────────────────
const devFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: "HH:mm:ss" }),
  winston.format.errors({ stack: true }),
  winston.format.printf(({ level, message, timestamp, traceId, durationMs, stack }) => {
    let line = `${timestamp} ${level}: ${message}`;
    if (traceId)    line += ` [trace:${traceId.slice(0, 8)}]`;
    if (durationMs) line += ` (${durationMs}ms)`;
    if (stack)      line += `\n${stack}`;
    return line;
  })
);

// ── Transports ────────────────────────────────────────────────────────────
const transports = [
  // Errors only — separate file for fast incident triage
  new DailyRotateFile({
    filename:     path.join(LOG_DIR, "error-%DATE%.log"),
    datePattern:  "YYYY-MM-DD",
    level:        "error",
    maxFiles:     "14d",
    maxSize:      "100m",
    zippedArchive: true,
    format:        jsonFormat,
  }),

  // All levels — combined log
  new DailyRotateFile({
    filename:     path.join(LOG_DIR, "combined-%DATE%.log"),
    datePattern:  "YYYY-MM-DD",
    maxFiles:     "14d",
    maxSize:      "100m",
    zippedArchive: true,
    format:        jsonFormat,
  }),
];

// Console transport for non-production
if (NODE_ENV !== "production") {
  transports.push(
    new winston.transports.Console({ format: devFormat })
  );
}

// ── Logger instance ───────────────────────────────────────────────────────
const logger = winston.createLogger({
  level:            LOG_LEVEL,
  defaultMeta:      { service: "edunexus-backend", env: NODE_ENV },
  transports,
  exceptionHandlers: [
    new DailyRotateFile({
      filename:    path.join(LOG_DIR, "exceptions-%DATE%.log"),
      datePattern: "YYYY-MM-DD",
      maxFiles:    "14d",
      format:      jsonFormat,
    }),
  ],
  rejectionHandlers: [
    new DailyRotateFile({
      filename:    path.join(LOG_DIR, "rejections-%DATE%.log"),
      datePattern: "YYYY-MM-DD",
      maxFiles:    "14d",
      format:      jsonFormat,
    }),
  ],
});

/**
 * logSlowRequest — Convenience helper for slow-request warnings.
 * Called by the observability middleware automatically.
 */
logger.logSlowRequest = function (method, path, durationMs, traceId, threshold) {
  this.warn("Slow request detected", {
    method,
    path,
    durationMs,
    traceId,
    threshold,
    alert: "slow_request",
  });
};

/**
 * logSlowQuery — Convenience helper for slow MongoDB queries.
 */
logger.logSlowQuery = function (collection, operation, durationMs, filter) {
  this.warn("Slow database query", {
    collection,
    operation,
    durationMs,
    filter: JSON.stringify(filter || {}).slice(0, 200),
    alert: "slow_query",
  });
};

module.exports = logger;
