/**
 * agent/runtime/AgentSession.js — In-Request Session State Manager
 *
 * Manages the mutable state of a single agent execution run.
 * One AgentSession is created per HTTP request; it is NOT persisted
 * directly (persistence is handled by ConversationMemory via MongoDB).
 *
 * Tracks:
 *   - Step count (against AGENT_MAX_STEPS limit)
 *   - Tool call count (against AGENT_MAX_TOOL_CALLS limit)
 *   - Execution timeline (for tracing / diagnostics)
 *   - Current task status (state machine)
 */

"use strict";

const { AgentErrors, AGENT_ERROR_CODES } = require("../errors/AgentErrors");

// ── Task Status State Machine ─────────────────────────────────────────────
const TASK_STATES = Object.freeze({
  CREATED:         "CREATED",
  UNDERSTANDING:   "UNDERSTANDING",
  PLANNING:        "PLANNING",
  WAITING_INPUT:   "WAITING_FOR_INPUT",
  READY:           "READY",
  EXECUTING:       "EXECUTING",
  VALIDATING:      "VALIDATING",
  COMPLETED:       "COMPLETED",
  FAILED:          "FAILED",
  CANCELLED:       "CANCELLED",
  BLOCKED:         "BLOCKED",
});

// Valid state transitions
const VALID_TRANSITIONS = Object.freeze({
  [TASK_STATES.CREATED]:       [TASK_STATES.UNDERSTANDING, TASK_STATES.CANCELLED],
  [TASK_STATES.UNDERSTANDING]: [TASK_STATES.PLANNING, TASK_STATES.EXECUTING, TASK_STATES.FAILED],
  [TASK_STATES.PLANNING]:      [TASK_STATES.READY, TASK_STATES.WAITING_INPUT, TASK_STATES.FAILED],
  [TASK_STATES.WAITING_INPUT]: [TASK_STATES.READY, TASK_STATES.CANCELLED],
  [TASK_STATES.READY]:         [TASK_STATES.EXECUTING, TASK_STATES.CANCELLED],
  [TASK_STATES.EXECUTING]:     [TASK_STATES.VALIDATING, TASK_STATES.COMPLETED, TASK_STATES.FAILED, TASK_STATES.BLOCKED],
  [TASK_STATES.VALIDATING]:    [TASK_STATES.COMPLETED, TASK_STATES.FAILED],
  [TASK_STATES.COMPLETED]:     [], // Terminal
  [TASK_STATES.FAILED]:        [], // Terminal
  [TASK_STATES.CANCELLED]:     [], // Terminal
  [TASK_STATES.BLOCKED]:       [TASK_STATES.EXECUTING, TASK_STATES.CANCELLED],
});

class AgentSession {
  /**
   * @param {string} requestId
   * @param {string} conversationId
   * @param {object} limits
   */
  constructor(requestId, conversationId, limits = {}) {
    this.requestId      = requestId;
    this.conversationId = conversationId;

    // Configurable limits (from env or defaults)
    this.maxSteps     = limits.maxSteps     || getEnvInt("AGENT_MAX_STEPS",     10);
    this.maxToolCalls = limits.maxToolCalls || getEnvInt("AGENT_MAX_TOOL_CALLS", 5);
    this.maxRetries   = limits.maxRetries   || getEnvInt("AGENT_MAX_RETRIES",    2);
    this.timeoutMs    = limits.timeoutMs    || getEnvInt("AGENT_TIMEOUT_MS",     30000);

    // State
    this._status    = TASK_STATES.CREATED;
    this._stepCount = 0;
    this._toolCalls = 0;
    this._retries   = 0;
    this._startedAt = Date.now();
    this._timeline  = [{ state: TASK_STATES.CREATED, at: Date.now() }];
    this._cancelled = false;
  }

  // ── State Machine ─────────────────────────────────────────────────────

  get status() { return this._status; }

  /**
   * Transition to a new state.
   * @param {string} newState — TASK_STATES value
   * @throws {AgentError} on invalid transition
   */
  transition(newState) {
    const allowed = VALID_TRANSITIONS[this._status];
    if (!allowed || !allowed.includes(newState)) {
      throw AgentErrors.internal(
        `Invalid task transition: ${this._status} → ${newState}`,
        { requestId: this.requestId }
      );
    }
    this._status = newState;
    this._timeline.push({ state: newState, at: Date.now() });
  }

  transitionIfValid(newState) {
    const allowed = VALID_TRANSITIONS[this._status];
    if (allowed && allowed.includes(newState)) {
      this.transition(newState);
    }
  }

  // ── Limit Enforcement ─────────────────────────────────────────────────

  /**
   * Increment step counter and throw if limit exceeded.
   */
  incrementStep() {
    this._stepCount++;
    if (this._stepCount > this.maxSteps) {
      throw AgentErrors.limitReached(
        `Agent step limit (${this.maxSteps}) exceeded on request ${this.requestId}`
      );
    }
  }

  /**
   * Increment tool call counter and throw if limit exceeded.
   */
  incrementToolCall() {
    this._toolCalls++;
    if (this._toolCalls > this.maxToolCalls) {
      throw AgentErrors.create(
        AGENT_ERROR_CODES.AGENT_TOOL_CALL_LIMIT,
        `Tool call limit (${this.maxToolCalls}) exceeded on request ${this.requestId}`
      );
    }
  }

  /**
   * Increment retry counter and throw if limit exceeded.
   */
  incrementRetry() {
    this._retries++;
    if (this._retries > this.maxRetries) {
      throw AgentErrors.create(
        AGENT_ERROR_CODES.AGENT_LIMIT_REACHED,
        `Max retries (${this.maxRetries}) exceeded on request ${this.requestId}`
      );
    }
  }

  /**
   * Check if the request has exceeded its timeout.
   * Call periodically in long-running loops.
   */
  checkTimeout() {
    if (Date.now() - this._startedAt > this.timeoutMs) {
      throw AgentErrors.timeout(
        `Agent request ${this.requestId} exceeded timeout of ${this.timeoutMs}ms`
      );
    }
  }

  /**
   * Mark the session as cancelled.
   */
  cancel() {
    this._cancelled = true;
    this.transitionIfValid(TASK_STATES.CANCELLED);
  }

  get isCancelled() { return this._cancelled; }

  // ── Metrics ───────────────────────────────────────────────────────────

  get elapsedMs() {
    return Date.now() - this._startedAt;
  }

  getMetrics() {
    return {
      stepCount:  this._stepCount,
      toolCalls:  this._toolCalls,
      retries:    this._retries,
      elapsedMs:  this.elapsedMs,
      timeline:   this._timeline,
      finalState: this._status,
    };
  }

  /**
   * Log-safe representation — no sensitive data.
   */
  toLogSafe() {
    return {
      requestId:      this.requestId,
      conversationId: this.conversationId,
      status:         this._status,
      stepCount:      this._stepCount,
      toolCalls:      this._toolCalls,
      elapsedMs:      this.elapsedMs,
    };
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function getEnvInt(key, defaultVal) {
  const v = parseInt(process.env[key], 10);
  return isNaN(v) ? defaultVal : v;
}

module.exports = { AgentSession, TASK_STATES };
