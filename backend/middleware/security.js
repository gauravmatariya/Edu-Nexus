/**
 * middleware/security.js — Enterprise security middleware.
 *
 * Provides:
 *   strictRateLimiter  — 10 req/min on auth endpoints (bruteforce protection)
 *   validateContentType — rejects non-JSON bodies on JSON-only routes
 *   sanitizeOutput      — strips sensitive fields from all responses
 *   requireHttps        — enforces HTTPS in production (trust-proxy aware)
 */

const rateLimit = require("express-rate-limit");
const { env }   = require("../config/env");
const metrics   = require("../config/metrics");
const logger    = require("../utils/logger");

// ── Strict Rate Limiter — Auth Endpoints ──────────────────────────────────
/**
 * Used on: POST /login, POST /signup, POST /api/auth/refresh
 * Limits each IP to 10 requests per minute.
 * On breach: logs + increments auth_failures metric.
 */
const strictRateLimiter = rateLimit({
  windowMs:        60 * 1000, // 1 minute
  max:             env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders:   false,
  handler: (req, res) => {
    metrics.inc("auth_failures");
    logger.warn("Rate limit exceeded on auth endpoint", {
      ip:      req.ip,
      path:    req.originalUrl,
      traceId: req.traceId,
    });
    res.status(429).json({
      error:   "Too many requests",
      details: `Maximum ${env.LOGIN_RATE_LIMIT_MAX} requests per minute on this endpoint.`,
      retryAfter: 60,
    });
  },
  skip: (req) => env.NODE_ENV === "test", // Don't rate-limit tests
});

// ── Content-Type Validator ────────────────────────────────────────────────
/**
 * Rejects requests with a body that are NOT application/json.
 * Applied only to POST/PUT/PATCH routes.
 * GET/DELETE/HEAD/OPTIONS are always allowed through.
 */
const validateContentType = (req, res, next) => {
  const needsBody = ["POST", "PUT", "PATCH"].includes(req.method);
  if (!needsBody) return next();

  // Skip multipart (file uploads handled by multer)
  const ct = req.headers["content-type"] || "";
  if (ct.startsWith("multipart/form-data")) return next();
  if (ct.startsWith("application/x-www-form-urlencoded")) return next();

  // If there's a body, it must be JSON
  const hasBody = parseInt(req.headers["content-length"] || "0") > 0
    || req.headers["transfer-encoding"];

  if (hasBody && !ct.includes("application/json")) {
    return res.status(415).json({
      error:   "Unsupported Media Type",
      details: "Content-Type must be application/json for this endpoint.",
    });
  }

  next();
};

// ── Output Sanitizer ──────────────────────────────────────────────────────
/**
 * Strips internal/sensitive fields from JSON responses.
 * Uses res.json override to intercept all JSON output.
 *
 * Strips: password, __v, passwordHistory, mfaSecret, mfaBackupCodes,
 *         google.access_token, google.refresh_token
 */
const STRIP_FIELDS = new Set([
  "password", "__v", "passwordHistory", "mfaSecret", "mfaBackupCodes",
]);

function deepSanitize(obj) {
  if (obj === null || obj === undefined) return obj;
  // Preserve Date instances
  if (obj instanceof Date) return obj;
  // Convert BSON / Mongoose ObjectIds to hex strings
  if (typeof obj === "object" && (obj._bsontype === "ObjectID" || obj._bsontype === "ObjectId" || (obj.constructor && obj.constructor.name === "ObjectId"))) {
    return obj.toString();
  }
  // Preserve Buffers
  if (Buffer.isBuffer(obj)) return obj;
  if (Array.isArray(obj)) return obj.map(deepSanitize);
  if (typeof obj === "object") {
    // If it's a special class instance with toJSON (except plain Object), call toJSON first
    if (obj.constructor && obj.constructor.name !== "Object" && typeof obj.toJSON === "function") {
      return deepSanitize(obj.toJSON());
    }
    const cleaned = {};
    for (const [key, val] of Object.entries(obj)) {
      if (STRIP_FIELDS.has(key)) continue;
      // Redact nested Google OAuth tokens
      if (key === "google" && val && typeof val === "object") {
        cleaned.google = {
          email:      val.email || null,
          connected:  !!(val.access_token || val.refresh_token),
        };
        continue;
      }
      cleaned[key] = deepSanitize(val);
    }
    return cleaned;
  }
  return obj;
}

const sanitizeOutput = (req, res, next) => {
  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      origJson(deepSanitize(body));
    } catch {
      origJson(body);
    }
  };
  next();
};

// ── HTTPS Enforcer ────────────────────────────────────────────────────────
/**
 * In production, redirect all HTTP requests to HTTPS.
 * Trust x-forwarded-proto from Render/Vercel proxy layers.
 */
const requireHttps = (req, res, next) => {
  if (env.NODE_ENV !== "production") return next();
  const proto = req.headers["x-forwarded-proto"] || req.protocol;
  if (proto !== "https") {
    return res.redirect(301, `https://${req.hostname}${req.originalUrl}`);
  }
  next();
};

module.exports = { strictRateLimiter, validateContentType, sanitizeOutput, requireHttps };
