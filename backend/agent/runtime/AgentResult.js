/**
 * agent/runtime/AgentResult.js — Standardized Agent Result + Backward-Compat Adapter
 *
 * Every agent execution produces one AgentResult.
 * The backward-compat adapter ensures the existing frontend response shape
 * (which expects { message: { content }, session_id, sources }) is preserved.
 *
 * Future steps may expose richer fields without breaking the current UI.
 */

"use strict";

// ── Task Status Constants ─────────────────────────────────────────────────
const TASK_STATUS = Object.freeze({
  COMPLETED:  "completed",
  FAILED:     "failed",
  CANCELLED:  "cancelled",
  PARTIAL:    "partial",
});

// ── AgentResult ───────────────────────────────────────────────────────────
class AgentResult {
  /**
   * @param {object} data
   * @param {boolean} data.success
   * @param {string}  data.requestId
   * @param {string}  [data.conversationId]
   * @param {string}  data.status         — TASK_STATUS value
   * @param {string}  data.answer         — The main text response
   * @param {string}  [data.planSummary]  — High-level plan description (safe to expose)
   * @param {Array}   [data.actions]      — Future: executed actions list
   * @param {Array}   [data.artifacts]    — Future: generated files/outputs
   * @param {object}  [data.data]         — Future: structured data payload
   * @param {Array}   [data.warnings]     — Non-fatal warnings for the user
   * @param {Array}   [data.sources]      — Knowledge sources cited
   * @param {object}  data.metrics
   * @param {string}  [data.errorCode]    — If success=false
   * @param {string}  [data.userError]    — Safe user-facing error message
   */
  constructor(data) {
    this.success        = data.success ?? true;
    this.requestId      = data.requestId;
    this.conversationId = data.conversationId || null;
    this.status         = data.status || TASK_STATUS.COMPLETED;
    this.answer         = data.answer || "";
    this.planSummary    = data.planSummary || null;
    this.actions        = data.actions || [];
    this.artifacts      = data.artifacts || [];
    this.data           = data.data || null;
    this.warnings       = data.warnings || [];
    this.sources        = data.sources || [];
    this.metrics        = {
      durationMs: data.metrics?.durationMs || 0,
      provider:   data.metrics?.provider   || null,
      model:      data.metrics?.model      || null,
    };
    this.errorCode  = data.errorCode  || null;
    this.userError  = data.userError  || null;

    // Internal flag — never serialized to client
    this._eventLog  = data._eventLog  || [];
  }

  // ── Factory Methods ──────────────────────────────────────────────────────

  static success(answer, meta = {}) {
    return new AgentResult({
      success:        true,
      status:         TASK_STATUS.COMPLETED,
      answer,
      requestId:      meta.requestId,
      conversationId: meta.conversationId,
      planSummary:    meta.planSummary    || null,
      sources:        meta.sources        || [],
      metrics:        meta.metrics        || {},
      _eventLog:      meta.eventLog       || [],
    });
  }

  static failure(errorCode, userMessage, meta = {}) {
    return new AgentResult({
      success:        false,
      status:         TASK_STATUS.FAILED,
      answer:         userMessage || "An error occurred. Please try again.",
      requestId:      meta.requestId,
      conversationId: meta.conversationId,
      errorCode,
      userError:      userMessage,
      metrics:        meta.metrics || {},
      _eventLog:      meta.eventLog || [],
    });
  }

  static fromAgentError(agentError, meta = {}) {
    return AgentResult.failure(agentError.code, agentError.userMessage, meta);
  }

  // ── Backward-Compatible Response Shape ───────────────────────────────────

  /**
   * Convert to the existing response shape that the frontend IntelligenceChat
   * component already expects:
   *   { message: { content, sources }, session_id }
   *
   * This MUST remain stable so the existing UI continues to work without change.
   */
  toBackwardCompatResponse() {
    if (!this.success) {
      return {
        success:    false,
        error:      this.userError || "An error occurred.",
        code:       this.errorCode || "INTERNAL_AGENT_ERROR",
        session_id: this.conversationId || null,
      };
    }

    return {
      // Existing shape — IntelligenceChat reads data.message.content || data.response
      message: {
        content: this.answer,
        sources: this.sources,
        role:    "assistant",
      },
      response:   this.answer,   // Fallback field (some paths read this)
      session_id: this.conversationId || null,

      // Extended fields for future use (current UI ignores these)
      _agent: {
        requestId:   this.requestId,
        planSummary: this.planSummary,
        metrics:     this.metrics,
        warnings:    this.warnings,
      },
    };
  }

  /**
   * Safe diagnostic representation — omits event log internals.
   * Used by the dev diagnostic endpoint.
   */
  toDiagnosticJSON() {
    return {
      success:        this.success,
      requestId:      this.requestId,
      conversationId: this.conversationId,
      status:         this.status,
      answerLength:   this.answer?.length || 0,
      planSummary:    this.planSummary,
      sourcesCount:   this.sources.length,
      warningsCount:  this.warnings.length,
      metrics:        this.metrics,
      errorCode:      this.errorCode,
      eventCount:     this._eventLog.length,
      // Never expose raw event log in client-facing responses
    };
  }
}

module.exports = { AgentResult, TASK_STATUS };
