/**
 * agent/observability/AgentLogger.js — Structured Agent Observability Logger
 *
 * Wraps the existing utils/logger.js with agent-specific structured fields.
 *
 * PRIVACY RULES — never log:
 *   - passwords or password hashes
 *   - JWT tokens or authorization headers
 *   - API keys or secrets
 *   - Full database records with personal data
 *   - Raw chain-of-thought or private reasoning
 *
 * Fields always included in agent logs:
 *   requestId, sessionId, conversationId, userId, agentName, eventType,
 *   durationMs, provider, model, status, errorCode
 */

"use strict";

const logger = require("../../utils/logger");

// ── Sensitive fields that must NEVER appear in logs ───────────────────────
const FORBIDDEN_FIELDS = new Set([
  "password", "passwordHash", "hash",
  "token", "accessToken", "refreshToken", "authToken",
  "apiKey", "api_key", "x-api-key",
  "secret", "signingSecret",
  "mfaSecret", "mfaBackupCodes",
]);

// ── AgentLogger ───────────────────────────────────────────────────────────
class AgentLogger {
  constructor(agentName = "AgentRuntime") {
    this._agentName = agentName;
  }

  /**
   * Log an agent runtime event.
   *
   * @param {string} eventType  — AGENT_EVENTS value
   * @param {object} meta       — Operational metadata (no secrets)
   */
  event(eventType, meta = {}) {
    logger.info(`[Agent] ${eventType}`, {
      agentName:      this._agentName,
      eventType,
      ...sanitizeForLog(meta),
    });
  }

  /**
   * Log an informational agent event (alias for success-level info logging).
   * This is needed because AgentOrchestrator calls agentLogger.info().
   */
  info(message, meta = {}) {
    logger.info(`[Agent] ${message}`, {
      agentName: this._agentName,
      ...sanitizeForLog(meta),
    });
  }

  /**
   * Log a successful agent operation.
   */
  success(message, meta = {}) {
    logger.info(`[Agent] ${message}`, {
      agentName: this._agentName,
      status:    "success",
      ...sanitizeForLog(meta),
    });
  }

  /**
   * Log a warning (non-fatal issue).
   */
  warn(message, meta = {}) {
    logger.warn(`[Agent] ${message}`, {
      agentName: this._agentName,
      ...sanitizeForLog(meta),
    });
  }

  /**
   * Log an error. Includes errorCode but NOT stack trace in production.
   */
  error(message, err, meta = {}) {
    const isProduction = process.env.NODE_ENV === "production";

    logger.error(`[Agent] ${message}`, {
      agentName:  this._agentName,
      errorCode:  err?.code    || "UNKNOWN",
      errorMsg:   err?.message || String(err),
      // Stack trace only in non-production
      ...(isProduction ? {} : { stack: err?.stack?.split("\n").slice(0, 5) }),
      ...sanitizeForLog(meta),
    });
  }

  /**
   * Log the start of a request.
   */
  requestStart(context) {
    logger.info("[Agent] Request started", {
      agentName:      this._agentName,
      requestId:      context.requestId,
      sessionId:      context.sessionId,
      conversationId: context.conversationId,
      userId:         context.user?.id,
      role:           context.user?.role,
      page:           context.location?.page,
      messageLength:  context.task?.userPrompt?.length || 0,
    });
  }

  /**
   * Log the completion of a request with timing.
   */
  requestComplete(context, result, durationMs) {
    logger.info("[Agent] Request completed", {
      agentName:      this._agentName,
      requestId:      context.requestId,
      userId:         context.user?.id,
      success:        result.success,
      status:         result.status,
      intent:         context.task?.intent,
      provider:       result.metrics?.provider,
      model:          result.metrics?.model,
      durationMs,
    });
  }

  /**
   * Log a permission denial.
   */
  permissionDenied(userId, role, permission, context = {}) {
    logger.warn("[Agent] Permission denied", {
      agentName:  this._agentName,
      userId,
      role,
      permission,
      requestId:  context.requestId,
      intent:     context.task?.intent,
    });
  }
}

// ── Singleton instances ────────────────────────────────────────────────────
const agentLogger      = new AgentLogger("AgentRuntime");
const supervisorLogger = new AgentLogger("SupervisorAgent");
const routerLogger     = new AgentLogger("ProviderRouter");

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Recursively remove forbidden fields from a log object.
 * Prevents accidental credential leakage.
 */
function sanitizeForLog(obj) {
  if (!obj || typeof obj !== "object") return obj;

  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    if (FORBIDDEN_FIELDS.has(key.toLowerCase()) || FORBIDDEN_FIELDS.has(key)) {
      cleaned[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      cleaned[key] = sanitizeForLog(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

module.exports = {
  AgentLogger,
  agentLogger,
  supervisorLogger,
  routerLogger,
  sanitizeForLog,
};
