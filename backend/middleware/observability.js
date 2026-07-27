/**
 * middleware/observability.js — Request tracing, performance measurement, metrics.
 *
 * Provides:
 *   requestTracer   — attaches unique traceId to every request
 *   performanceTracer — measures and logs request duration
 *   metricsHandler  — GET /api/metrics endpoint (admin-only)
 *
 * Every request gets:
 *   req.traceId      — UUID v4
 *   req.startTime    — Date.now() at request arrival
 *   res.X-Trace-Id   — response header for client-side correlation
 *   res.X-Request-Duration-Ms — response time header
 */

const { randomUUID }   = require("crypto");
const logger           = require("../utils/logger");
const metrics          = require("../config/metrics");
const { env }          = require("../config/env");

// ── Request Tracer ────────────────────────────────────────────────────────
/**
 * Attaches a unique trace ID to every request.
 * Must be the FIRST middleware after body-parser.
 */
const requestTracer = (req, res, next) => {
  req.traceId  = req.headers["x-trace-id"] || randomUUID();
  req.startTime = Date.now();

  // Propagate to response headers
  res.setHeader("X-Trace-Id", req.traceId);

  // Attach traceId to user context after auth completes
  const origEnd = res.end.bind(res);
  res.end = (...args) => {
    const durationMs = Date.now() - req.startTime;
    res.setHeader("X-Request-Duration-Ms", durationMs);

    // Record metrics
    metrics.recordDuration(durationMs);
    metrics.inc("requests_total");
    if (res.statusCode >= 400) metrics.inc("errors_total");

    // Log slow requests
    if (durationMs > env.SLOW_REQUEST_MS) {
      logger.logSlowRequest(req.method, req.originalUrl, durationMs, req.traceId, env.SLOW_REQUEST_MS);
    }

    origEnd(...args);
  };

  next();
};

// ── Performance Tracer (Morgan-compatible stream) ─────────────────────────
/**
 * Structured request logger. Replaces morgan for JSON structured logging.
 * Logs every completed request with method, path, status, duration, userId.
 */
const performanceTracer = (req, res, next) => {
  res.on("finish", () => {
    const durationMs = Date.now() - (req.startTime || Date.now());

    // Only log API requests (skip static files + health checks)
    if (req.path === "/health" || req.path === "/ping" || req.path === "/ready") {
      return;
    }

    const logData = {
      traceId:    req.traceId,
      method:     req.method,
      path:       req.originalUrl,
      status:     res.statusCode,
      durationMs,
      userId:     req.user?.userId || "anonymous",
      role:       req.user?.role   || "none",
      ip:         req.ip || req.headers["x-forwarded-for"] || "unknown",
    };

    if (res.statusCode >= 500) {
      logger.error("Request completed with server error", logData);
    } else if (res.statusCode >= 400) {
      logger.warn("Request completed with client error", logData);
    } else {
      logger.info("Request completed", logData);
    }
  });

  next();
};

// ── Metrics Handler ───────────────────────────────────────────────────────
/**
 * Express route handler for GET /api/metrics.
 * Restricted to admin roles (enforced in server.js route mounting).
 */
const metricsHandler = (req, res) => {
  const snapshot = metrics.snapshot();
  res.json({
    success: true,
    metrics: snapshot,
    circuit_breakers: (() => {
      try {
        // Dynamically require to avoid circular dependency at module load
        const { getAllBreakerStates } = require("../utils/circuitBreaker");
        return getAllBreakerStates();
      } catch {
        return {};
      }
    })(),
  });
};

module.exports = { requestTracer, performanceTracer, metricsHandler };
