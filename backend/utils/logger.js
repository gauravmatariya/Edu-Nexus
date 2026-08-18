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

// ── Redaction — keys that must NEVER appear in logs ──────────────────────
const REDACT_KEYS = new Set([
  "password", "password_hash", "passwordHash", "passwordHistory",
  "token", "access_token", "accessToken", "refresh_token", "refreshToken",
  "api_key", "apiKey", "authorization", "Authorization",
  "cookie", "Cookie", "secret", "mfaSecret", "mfaBackupCodes",
  "jwt", "JWT_SECRET", "AI_ENGINE_API_KEY", "MONGODB_URI",
  "google_client_secret", "GOOGLE_CLIENT_SECRET",
  "x-internal-api-key", "x_internal_api_key",
]);

function redactObject(obj, depth = 0) {
  if (depth > 8) return obj; // Prevent infinite recursion
  if (Array.isArray(obj)) return obj.map(item => redactObject(item, depth + 1));
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = REDACT_KEYS.has(k) ? "[REDACTED]" : redactObject(v, depth + 1);
    }
    return out;
  }
  return obj;
}

const redactFormat = winston.format((info) => {
  // Redact top-level metadata fields (not message itself)
  const { level, message, timestamp, stack, ...meta } = info;
  const redacted = redactObject(meta);
  return Object.assign(Object.create(Object.getPrototypeOf(info)), info, redacted, {
    level, message, timestamp, stack,
  });
})();

// ── JSON formatter with consistent fields ─────────────────────────────────
const jsonFormat = winston.format.combine(
  redactFormat,
  winston.format.timestamp(),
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
