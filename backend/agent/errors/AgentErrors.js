/**
 * agent/errors/AgentErrors.js — Standardized Agent Runtime Error Codes
 *
 * All errors thrown inside the Agent Runtime are instances of AgentError.
 * This ensures:
 *   1. Error codes are machine-readable (no string parsing)
 *   2. Stack traces stay server-side
 *   3. User-facing messages are always safe
 */

"use strict";

// ── Error Code Registry ───────────────────────────────────────────────────
const AGENT_ERROR_CODES = Object.freeze({
  // Authentication / Authorization
  AUTHENTICATION_REQUIRED:  "AUTHENTICATION_REQUIRED",
  PERMISSION_DENIED:        "PERMISSION_DENIED",

  // Context
  CONTEXT_UNAVAILABLE:      "CONTEXT_UNAVAILABLE",
  CONTEXT_BUILD_FAILED:     "CONTEXT_BUILD_FAILED",

  // AI Provider
  AI_PROVIDER_UNAVAILABLE:  "AI_PROVIDER_UNAVAILABLE",
  AI_TIMEOUT:               "AI_TIMEOUT",
  AI_PROVIDER_ERROR:        "AI_PROVIDER_ERROR",
  AI_ALL_PROVIDERS_FAILED:  "AI_ALL_PROVIDERS_FAILED",

  // Tools
  TOOL_NOT_FOUND:           "TOOL_NOT_FOUND",
  TOOL_VALIDATION_FAILED:   "TOOL_VALIDATION_FAILED",
  TOOL_EXECUTION_FAILED:    "TOOL_EXECUTION_FAILED",

  // Agent Limits
  AGENT_LIMIT_REACHED:      "AGENT_LIMIT_REACHED",
  AGENT_TIMEOUT:            "AGENT_TIMEOUT",
  AGENT_STEP_LIMIT:         "AGENT_STEP_LIMIT",
  AGENT_TOOL_CALL_LIMIT:    "AGENT_TOOL_CALL_LIMIT",

  // Task lifecycle
  TASK_CANCELLED:           "TASK_CANCELLED",
  TASK_FAILED:              "TASK_FAILED",
  TASK_NOT_FOUND:           "TASK_NOT_FOUND",

  // Memory / Session
  SESSION_NOT_FOUND:        "SESSION_NOT_FOUND",
  SESSION_ISOLATION_FAILED: "SESSION_ISOLATION_FAILED",
  MEMORY_LOAD_FAILED:       "MEMORY_LOAD_FAILED",

  // Sensitive actions
  SENSITIVE_ACTION_BLOCKED: "SENSITIVE_ACTION_BLOCKED",

  // General
  INTERNAL_AGENT_ERROR:     "INTERNAL_AGENT_ERROR",
  VALIDATION_FAILED:        "VALIDATION_FAILED",
});

// ── User-facing safe messages (never expose stack traces) ─────────────────
const USER_FACING_MESSAGES = Object.freeze({
  AUTHENTICATION_REQUIRED:  "Authentication required. Please log in.",
  PERMISSION_DENIED:        "You don't have permission for this action.",
  CONTEXT_UNAVAILABLE:      "Unable to load your session context. Please try again.",
  CONTEXT_BUILD_FAILED:     "Unable to prepare your request context.",
  AI_PROVIDER_UNAVAILABLE:  "The AI service is temporarily unavailable. Please try again in a moment.",
  AI_TIMEOUT:               "The AI request timed out. Please try again.",
  AI_PROVIDER_ERROR:        "The AI service returned an error. Please try again.",
  AI_ALL_PROVIDERS_FAILED:  "All AI services are currently unavailable. Please try again later.",
  TOOL_NOT_FOUND:           "Requested capability is not available.",
  TOOL_VALIDATION_FAILED:   "The provided input is invalid.",
  TOOL_EXECUTION_FAILED:    "An error occurred while processing your request.",
  AGENT_LIMIT_REACHED:      "Request complexity limit reached. Please simplify your request.",
  AGENT_TIMEOUT:            "Your request took too long to process. Please try again.",
  AGENT_STEP_LIMIT:         "Maximum processing steps reached.",
  AGENT_TOOL_CALL_LIMIT:    "Maximum tool operations reached for this request.",
  TASK_CANCELLED:           "Request was cancelled.",
  TASK_FAILED:              "Unable to complete the requested task.",
  TASK_NOT_FOUND:           "Task not found.",
  SESSION_NOT_FOUND:        "Session not found. Please start a new conversation.",
  SESSION_ISOLATION_FAILED: "Unable to access conversation. Please try again.",
  MEMORY_LOAD_FAILED:       "Unable to load conversation history.",
  SENSITIVE_ACTION_BLOCKED: "This action requires additional verification.",
  INTERNAL_AGENT_ERROR:     "An internal error occurred. Please try again.",
  VALIDATION_FAILED:        "Invalid request.",
});

// ── AgentError Class ──────────────────────────────────────────────────────
class AgentError extends Error {
  /**
   * @param {string} code         — AGENT_ERROR_CODES value
   * @param {string} [internalMessage] — Technical detail (server-side only)
   * @param {object} [meta]       — Extra metadata for logging
   */
  constructor(code, internalMessage, meta = {}) {
    super(internalMessage || code);
    this.name       = "AgentError";
    this.code       = code;
    this.userMessage = USER_FACING_MESSAGES[code] || "An error occurred.";
    this.meta       = meta;
    this.isAgentError = true;

    // Preserve stack trace in V8
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, AgentError);
    }
  }

  /**
   * Safe client response — never expose stack trace or internal message.
   */
  toClientJSON() {
    return {
      success: false,
      error:   this.userMessage,
      code:    this.code,
    };
  }
}

// ── Factory Helpers ───────────────────────────────────────────────────────
const AgentErrors = {
  codes: AGENT_ERROR_CODES,

  create(code, internalMessage, meta) {
    return new AgentError(code, internalMessage, meta);
  },

  authRequired(detail)     { return new AgentError(AGENT_ERROR_CODES.AUTHENTICATION_REQUIRED, detail); },
  permissionDenied(detail) { return new AgentError(AGENT_ERROR_CODES.PERMISSION_DENIED, detail); },
  providerDown(detail)     { return new AgentError(AGENT_ERROR_CODES.AI_PROVIDER_UNAVAILABLE, detail); },
  allProvidersFailed(d)    { return new AgentError(AGENT_ERROR_CODES.AI_ALL_PROVIDERS_FAILED, d); },
  timeout(detail)          { return new AgentError(AGENT_ERROR_CODES.AI_TIMEOUT, detail); },
  toolNotFound(name)       { return new AgentError(AGENT_ERROR_CODES.TOOL_NOT_FOUND, `Tool not found: ${name}`, { tool: name }); },
  limitReached(detail)     { return new AgentError(AGENT_ERROR_CODES.AGENT_LIMIT_REACHED, detail); },
  sensitiveBlocked(action) { return new AgentError(AGENT_ERROR_CODES.SENSITIVE_ACTION_BLOCKED, `Blocked: ${action}`, { action }); },
  internal(detail, meta)   { return new AgentError(AGENT_ERROR_CODES.INTERNAL_AGENT_ERROR, detail, meta); },

  /**
   * Wrap any unknown error as AgentError for consistent handling.
   */
  wrap(err) {
    if (err && err.isAgentError) return err;
    const code =
      err?.code === "ECONNREFUSED" || err?.code === "ETIMEDOUT" ? AGENT_ERROR_CODES.AI_PROVIDER_UNAVAILABLE :
      err?.code === "ECONNABORTED"                              ? AGENT_ERROR_CODES.AI_TIMEOUT :
      AGENT_ERROR_CODES.INTERNAL_AGENT_ERROR;
    return new AgentError(code, err?.message, { originalCode: err?.code });
  },
};

module.exports = { AgentError, AgentErrors, AGENT_ERROR_CODES };
