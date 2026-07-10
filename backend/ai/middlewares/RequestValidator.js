/**
 * ai/middlewares/RequestValidator.js
 *
 * Request Validation Layer (AI Module Only).
 *
 * Validates the structure and content of incoming AI API requests before
 * they reach any controller or service. Ensures that requests are well-formed
 * and within defined constraints.
 *
 * SCOPE: This validator applies only to AI Copilot routes.
 * It does not interfere with main application routes.
 *
 * SECURITY:
 *  - Rejects requests with unexpected field shapes
 *  - Enforces maximum payload sizes to prevent abuse
 *  - Sanitizes string inputs (strips leading/trailing whitespace)
 *  - Never echoes raw user input back in error messages
 *
 * CURRENT STATE: Returns 503 for all requests since AI is not yet enabled.
 * When AI routes are activated, replace the 503 guard with actual validation.
 */

"use strict";

const { configurationManager } = require("../core/ConfigurationManager");
const { aiCopilotLogger }      = require("../utils/AICopilotLogger");

// ── Validation constants ──────────────────────────────────────────────────

const MAX_MESSAGE_LENGTH  = 4000;  // characters
const MAX_HISTORY_LENGTH  = 50;    // number of prior messages
const VALID_ROLES         = new Set(["user", "assistant", "system"]);
const REQUIRED_CHAT_FIELDS = ["message"];

// ── Validators ────────────────────────────────────────────────────────────

/**
 * Validate a single message object in a conversation history array.
 * @param {unknown} msg
 * @param {number}  index
 * @returns {string|null}  Error message or null if valid.
 */
function validateHistoryMessage(msg, index) {
  if (!msg || typeof msg !== "object") {
    return `history[${index}]: must be an object`;
  }
  if (!VALID_ROLES.has(msg.role)) {
    return `history[${index}].role: must be one of ${[...VALID_ROLES].join(", ")}`;
  }
  if (typeof msg.content !== "string" || msg.content.trim().length === 0) {
    return `history[${index}].content: must be a non-empty string`;
  }
  return null;
}

// ── Middleware factory ────────────────────────────────────────────────────

/**
 * Validate an incoming AI chat request.
 * Expected body: { message: string, history?: Message[], sessionId?: string }
 */
const validateChatRequest = (req, res, next) => {
  // Guard: AI not yet enabled — return 503 for all AI requests
  if (!configurationManager.get("enabled")) {
    return res.status(503).json({
      error:   "AI Copilot is not yet available",
      code:    "AI_DISABLED",
      details: "The AI module is currently disabled. Check back in a future release.",
    });
  }

  const errors = [];
  const body   = req.body || {};

  // Required fields
  for (const field of REQUIRED_CHAT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) {
      errors.push(`Missing required field: "${field}"`);
    }
  }

  // message validation
  if (body.message !== undefined) {
    if (typeof body.message !== "string") {
      errors.push("Field \"message\" must be a string");
    } else if (body.message.trim().length === 0) {
      errors.push("Field \"message\" must not be empty");
    } else if (body.message.length > MAX_MESSAGE_LENGTH) {
      errors.push(`Field "message" exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters`);
    } else {
      body.message = body.message.trim();
    }
  }

  // history validation (optional)
  if (body.history !== undefined) {
    if (!Array.isArray(body.history)) {
      errors.push("Field \"history\" must be an array");
    } else if (body.history.length > MAX_HISTORY_LENGTH) {
      errors.push(`Field "history" exceeds maximum of ${MAX_HISTORY_LENGTH} messages`);
    } else {
      for (let i = 0; i < body.history.length; i++) {
        const err = validateHistoryMessage(body.history[i], i);
        if (err) errors.push(err);
      }
    }
  }

  // sessionId (optional but must be a string if present)
  if (body.sessionId !== undefined && typeof body.sessionId !== "string") {
    errors.push("Field \"sessionId\" must be a string");
  }

  if (errors.length > 0) {
    aiCopilotLogger.warn({ message: "AI request validation failed", errorCount: errors.length });
    return res.status(400).json({
      error:  "Invalid AI request",
      code:   "VALIDATION_ERROR",
      errors,
    });
  }

  next();
};

/**
 * Generic request size guard — rejects requests with unexpectedly large bodies.
 * Applied before body-specific validators.
 */
const validateRequestSize = (req, res, next) => {
  const contentLength = parseInt(req.headers["content-length"] || "0", 10);
  const MAX_BYTES = 64 * 1024; // 64 KB

  if (contentLength > MAX_BYTES) {
    return res.status(413).json({
      error: "Request body too large",
      code:  "PAYLOAD_TOO_LARGE",
      limit: `${MAX_BYTES / 1024} KB`,
    });
  }
  next();
};

module.exports = {
  validateChatRequest,
  validateRequestSize,
  MAX_MESSAGE_LENGTH,
  MAX_HISTORY_LENGTH,
};
