/**
 * agent/tools/ToolAuditLogger.js — Tool Execution Audit Events
 *
 * Step 4: Structured audit logging for every tool lifecycle event.
 *
 * Events emitted:
 *   TOOL_SELECTED            — Planner selected a tool
 *   TOOL_VALIDATION_STARTED  — Input validation begun
 *   TOOL_VALIDATION_COMPLETED— Input validated OK
 *   TOOL_EXECUTION_STARTED   — Tool execute() called
 *   TOOL_EXECUTION_COMPLETED — Tool returned successfully
 *   TOOL_DENIED              — Permission/capability check failed
 *   TOOL_FAILED              — Tool threw an error
 *   TOOL_TIMEOUT             — Tool exceeded timeout
 *
 * Security: Never logs raw payloads, credentials, or database results.
 */

"use strict";

const logger = require("../../utils/logger");

// ── Event type constants ──────────────────────────────────────────────────
const TOOL_EVENTS = Object.freeze({
  TOOL_SELECTED:             "TOOL_SELECTED",
  TOOL_VALIDATION_STARTED:   "TOOL_VALIDATION_STARTED",
  TOOL_VALIDATION_COMPLETED: "TOOL_VALIDATION_COMPLETED",
  TOOL_EXECUTION_STARTED:    "TOOL_EXECUTION_STARTED",
  TOOL_EXECUTION_COMPLETED:  "TOOL_EXECUTION_COMPLETED",
  TOOL_DENIED:               "TOOL_DENIED",
  TOOL_FAILED:               "TOOL_FAILED",
  TOOL_TIMEOUT:              "TOOL_TIMEOUT",
});

class ToolAuditLogger {
  /**
   * Emit a tool audit event.
   *
   * @param {string} event       — TOOL_EVENTS value
   * @param {object} meta        — Non-sensitive metadata
   */
  static emit(event, meta = {}) {
    // Scrub any accidentally included sensitive keys
    const safe = ToolAuditLogger._scrub(meta);

    logger.info(`[ToolAudit] ${event}`, {
      event,
      ...safe,
      ts: new Date().toISOString(),
    });
  }

  /**
   * Log tool selected by planner.
   */
  static selected({ requestId, planId, stepId, toolName, userId }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_SELECTED, {
      requestId, planId, stepId, toolName, userId,
    });
  }

  /**
   * Log tool validation start.
   */
  static validationStarted({ requestId, stepId, toolName, userId }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_VALIDATION_STARTED, {
      requestId, stepId, toolName, userId,
    });
  }

  /**
   * Log tool validation completed.
   */
  static validationCompleted({ requestId, stepId, toolName, userId }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_VALIDATION_COMPLETED, {
      requestId, stepId, toolName, userId,
    });
  }

  /**
   * Log tool execution start.
   */
  static executionStarted({ requestId, planId, stepId, toolName, userId }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_EXECUTION_STARTED, {
      requestId, planId, stepId, toolName, userId,
    });
  }

  /**
   * Log tool execution success.
   */
  static executionCompleted({ requestId, planId, stepId, toolName, userId, durationMs }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_EXECUTION_COMPLETED, {
      requestId, planId, stepId, toolName, userId, durationMs,
    });
  }

  /**
   * Log tool denied (permission/capability).
   */
  static denied({ requestId, planId, stepId, toolName, userId, reason }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_DENIED, {
      requestId, planId, stepId, toolName, userId,
      reason: String(reason || "").substring(0, 200),
    });
  }

  /**
   * Log tool failure.
   */
  static failed({ requestId, planId, stepId, toolName, userId, errorCode, reason }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_FAILED, {
      requestId, planId, stepId, toolName, userId,
      errorCode: String(errorCode || "UNKNOWN").substring(0, 50),
      reason:    String(reason    || "").substring(0, 200),
    });
  }

  /**
   * Log tool timeout.
   */
  static timeout({ requestId, planId, stepId, toolName, userId, timeoutMs }) {
    ToolAuditLogger.emit(TOOL_EVENTS.TOOL_TIMEOUT, {
      requestId, planId, stepId, toolName, userId, timeoutMs,
    });
  }

  // ── Private: remove sensitive keys ───────────────────────────────────────
  static _BLOCKED_KEYS = new Set([
    "password", "passwordhash", "passwordhistory",
    "token", "tokens", "refreshtoken", "accesstoken",
    "mfasecret", "mfabackupcodes",
    "apikey", "api_key", "x-api-key",
    "google", "sessions",
    "secret", "credential",
  ]);

  static _scrub(obj) {
    if (!obj || typeof obj !== "object") return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (ToolAuditLogger._BLOCKED_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = v;
      }
    }
    return out;
  }
}

module.exports = { ToolAuditLogger, TOOL_EVENTS };
