/**
 * middleware/agentRateLimiter.js — Per-endpoint AI rate limiters.
 *
 * Step 12: Tiered rate limiting for AI and agent endpoints.
 *
 * Design:
 *   - Each limiter is keyed by userId (from req.user) so one user
 *     cannot exhaust the system; IP fallback for unauthenticated paths.
 *   - Different tiers for different risk/cost levels.
 *   - All limiters skip in test environment.
 *   - Rejections are logged with traceId for audit.
 *
 * Limiters exported:
 *   chatRateLimiter           — 30 chat requests / minute / user
 *   agentTaskCreateLimiter    — 5 task creates / hour / user
 *   agentTaskActionLimiter    — 10 task actions (pause/resume/cancel) / hour / user
 *   fileUploadRateLimiter     — 10 uploads / hour / user
 *   bulkActionRateLimiter     — 3 bulk write operations / hour / user
 *   memoryRateLimiter         — 60 memory operations / hour / user
 */

"use strict";

const rateLimit = require("express-rate-limit");
const metrics   = require("../config/metrics");
const logger    = require("../utils/logger");
const { env }   = require("../config/env");

// ── Keyed by authenticated userId (falls back to IP) ─────────────────────
// express-rate-limit v8: custom keyGenerator MUST use ipKeyGenerator for
// IPv6 compliance when the key could include an IP address.
const { ipKeyGenerator } = require("express-rate-limit");

const keyByUser = (req) => {
  const userId = req.user?.userId || req.user?._id;
  if (userId) return `user:${userId}`;
  // v8 compliant IPv6-safe IP key
  return `ip:${ipKeyGenerator(req)}`;
};

// ── Generic rejection handler factory ────────────────────────────────────
function makeHandler(label) {
  return (req, res) => {
    metrics.inc("rate_limit_rejections");
    logger.warn(`Rate limit exceeded: ${label}`, {
      userId:  req.user?.userId,
      ip:      req.ip,
      path:    req.originalUrl,
      traceId: req.traceId,
      label,
    });
    res.status(429).json({
      error:       "Too many requests",
      details:     `${label}: rate limit exceeded. Please wait before retrying.`,
      retryAfter:  null, // Set by standard headers
    });
  };
}

// ── Limiters ──────────────────────────────────────────────────────────────

/**
 * chatRateLimiter — 30 chat messages per minute per user.
 * Applied on: POST /api/chat/message, POST /api/copilot/*
 */
const chatRateLimiter = rateLimit({
  windowMs:        60 * 1000,               // 1 minute
  max:             30,                       // 30 req/min/user
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("Chat (30/min)"),
  skip:            () => env.NODE_ENV === "test",
});

/**
 * agentTaskCreateLimiter — 5 background task creations per hour per user.
 * Background tasks are expensive — strictly bounded.
 * Applied on: POST /api/agent-tasks
 */
const agentTaskCreateLimiter = rateLimit({
  windowMs:        60 * 60 * 1000,          // 1 hour
  max:             5,
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("Agent Task Create (5/hr)"),
  skip:            () => env.NODE_ENV === "test",
});

/**
 * agentTaskActionLimiter — 20 task actions (pause/resume/cancel/confirm/input)
 * per hour per user.
 * Applied on: POST /api/agent-tasks/:id/pause|resume|cancel|confirm|input
 */
const agentTaskActionLimiter = rateLimit({
  windowMs:        60 * 60 * 1000,          // 1 hour
  max:             20,
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("Agent Task Actions (20/hr)"),
  skip:            () => env.NODE_ENV === "test",
});

/**
 * fileUploadRateLimiter — 10 file uploads per hour per user.
 * Applied on: POST /api/documents/upload, POST /api/importedFiles/upload
 */
const fileUploadRateLimiter = rateLimit({
  windowMs:        60 * 60 * 1000,          // 1 hour
  max:             10,
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("File Upload (10/hr)"),
  skip:            () => env.NODE_ENV === "test",
});

/**
 * bulkActionRateLimiter — 3 bulk write operations per hour per user.
 * Bulk operations are high-risk and expensive.
 * Applied on: routes that modify many records in one call.
 */
const bulkActionRateLimiter = rateLimit({
  windowMs:        60 * 60 * 1000,          // 1 hour
  max:             3,
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("Bulk Action (3/hr)"),
  skip:            () => env.NODE_ENV === "test",
});

/**
 * memoryRateLimiter — 60 memory reads/writes per hour per user.
 * Applied on: /api/agent-tasks routes that query memory.
 */
const memoryRateLimiter = rateLimit({
  windowMs:        60 * 60 * 1000,          // 1 hour
  max:             60,
  keyGenerator:    keyByUser,
  standardHeaders: true,
  legacyHeaders:   false,
  handler:         makeHandler("Memory Operations (60/hr)"),
  skip:            () => env.NODE_ENV === "test",
});

module.exports = {
  chatRateLimiter,
  agentTaskCreateLimiter,
  agentTaskActionLimiter,
  fileUploadRateLimiter,
  bulkActionRateLimiter,
  memoryRateLimiter,
};
