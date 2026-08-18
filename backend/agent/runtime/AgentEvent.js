/**
 * agent/runtime/AgentEvent.js — Agent Runtime Event Type Constants
 *
 * Every significant state change in the agent runtime emits a structured event.
 * Events are used for:
 *   1. Structured observability / tracing
 *   2. Future SSE progress streaming to the frontend
 *   3. Audit logging
 *
 * IMPORTANT: Events carry OPERATIONAL METADATA only.
 * Never include passwords, tokens, API keys, raw DB records, or chain-of-thought.
 */

"use strict";

// ── Event Type Registry ───────────────────────────────────────────────────
const AGENT_EVENTS = Object.freeze({
  // Lifecycle
  RUN_STARTED:          "RUN_STARTED",
  RUN_COMPLETED:        "RUN_COMPLETED",
  RUN_FAILED:           "RUN_FAILED",

  // Context
  CONTEXT_RESOLVED:     "CONTEXT_RESOLVED",
  CONTEXT_FAILED:       "CONTEXT_FAILED",

  // Intent
  INTENT_DETECTED:      "INTENT_DETECTED",

  // Planning — Step 3: granular plan/step events
  PLAN_CREATED:         "PLAN_CREATED",
  PLAN_SKIPPED:         "PLAN_SKIPPED",   // Simple query — no plan needed
  PLAN_VALIDATED:       "PLAN_VALIDATED", // Step 3
  PLAN_COMPLETED:       "PLAN_COMPLETED", // Step 3
  PLAN_FAILED:          "PLAN_FAILED",    // Step 3

  // Step events — Step 3
  STEP_READY:           "STEP_READY",
  STEP_STARTED:         "STEP_STARTED",
  STEP_COMPLETED:       "STEP_COMPLETED",
  STEP_FAILED:          "STEP_FAILED",
  STEP_BLOCKED:         "STEP_BLOCKED",
  WAITING_FOR_CONFIRMATION: "WAITING_FOR_CONFIRMATION",

  // Task
  TASK_STARTED:         "TASK_STARTED",
  TASK_COMPLETED:       "TASK_COMPLETED",
  TASK_FAILED:          "TASK_FAILED",
  TASK_CANCELLED:       "TASK_CANCELLED",

  // Tools
  TOOL_REQUESTED:       "TOOL_REQUESTED",
  TOOL_COMPLETED:       "TOOL_COMPLETED",
  TOOL_FAILED:          "TOOL_FAILED",

  // Agents
  AGENT_STARTED:        "AGENT_STARTED",
  AGENT_COMPLETED:      "AGENT_COMPLETED",
  AGENT_FAILED:         "AGENT_FAILED",

  // Provider
  PROVIDER_SELECTED:    "PROVIDER_SELECTED",
  PROVIDER_FAILED:      "PROVIDER_FAILED",
  PROVIDER_FALLBACK:    "PROVIDER_FALLBACK",
  PROVIDER_RETRY:       "PROVIDER_RETRY",

  // Memory
  MEMORY_LOADED:        "MEMORY_LOADED",
  MEMORY_SAVED:         "MEMORY_SAVED",

  // Response
  RESPONSE_GENERATED:   "RESPONSE_GENERATED",

  // Limits
  LIMIT_REACHED:        "LIMIT_REACHED",

  // Step 11: Long-running task lifecycle events
  TASK_CREATED:                "TASK_CREATED",
  TASK_QUEUED:                 "TASK_QUEUED",
  TASK_PROGRESS:               "TASK_PROGRESS",
  TASK_CHECKPOINT_CREATED:     "TASK_CHECKPOINT_CREATED",
  TASK_PAUSED:                 "TASK_PAUSED",
  TASK_RESUMED:                "TASK_RESUMED",
  TASK_WAITING_INPUT:          "TASK_WAITING_INPUT",
  TASK_INPUT_RECEIVED:         "TASK_INPUT_RECEIVED",
  TASK_WAITING_CONFIRMATION:   "TASK_WAITING_CONFIRMATION",
  TASK_CONFIRMED:              "TASK_CONFIRMED",
  TASK_CONFIRMATION_EXPIRED:   "TASK_CONFIRMATION_EXPIRED",
  TASK_WAITING_RESOURCE:       "TASK_WAITING_RESOURCE",
  TASK_CANCEL_REQUESTED:       "TASK_CANCEL_REQUESTED",
  TASK_CANCELLED:              "TASK_CANCELLED",
  TASK_RETRYING:               "TASK_RETRYING",
  TASK_RECONCILING:            "TASK_RECONCILING",
  TASK_COMPLETED:              "TASK_COMPLETED",
  TASK_FAILED:                 "TASK_FAILED",
  TASK_WORKER_LOST:            "TASK_WORKER_LOST",
  TASK_PERMISSION_BLOCKED:     "TASK_PERMISSION_BLOCKED",
  TASK_CONFLICT_DETECTED:      "TASK_CONFLICT_DETECTED",
  TASK_REPLAN_REQUIRED:        "TASK_REPLAN_REQUIRED",
  TASK_BATCH_COMPLETED:        "TASK_BATCH_COMPLETED",
  TASK_BATCH_FAILED:           "TASK_BATCH_FAILED",
});

// ── User-friendly progress labels (for future frontend display) ───────────
// Map event types to friendly UI strings. NEVER show internal reasoning.
const EVENT_UI_LABELS = Object.freeze({
  RUN_STARTED:       "Understanding request…",
  CONTEXT_RESOLVED:  "Identifying your session…",
  INTENT_DETECTED:   "Analysing request…",
  PLAN_CREATED:      "Preparing task…",
  PLAN_VALIDATED:    "Plan validated…",
  PLAN_COMPLETED:    "Task complete",
  STEP_READY:        "Step ready…",
  STEP_STARTED:      "Executing step…",
  STEP_COMPLETED:    "Step complete",
  STEP_FAILED:       "Step failed",
  STEP_BLOCKED:      "Step unavailable",
  WAITING_FOR_CONFIRMATION: "Awaiting confirmation…",
  TASK_STARTED:      "Processing…",
  PROVIDER_SELECTED: "Connecting to AI…",
  PROVIDER_FALLBACK: "Switching AI provider…",
  MEMORY_LOADED:     "Loading conversation…",
  RESPONSE_GENERATED:"Preparing response…",
  RUN_COMPLETED:     "Completed",
  RUN_FAILED:        "Request failed",
  LIMIT_REACHED:     "Complexity limit reached",
  // Step 11: task lifecycle labels
  TASK_CREATED:              "Task created",
  TASK_QUEUED:               "Task queued for background execution",
  TASK_PROGRESS:             "Task running…",
  TASK_CHECKPOINT_CREATED:   "Progress saved",
  TASK_PAUSED:               "Task paused",
  TASK_RESUMED:              "Task resuming…",
  TASK_WAITING_INPUT:        "Task waiting for your input",
  TASK_WAITING_CONFIRMATION: "Task waiting for confirmation",
  TASK_CANCEL_REQUESTED:     "Cancellation requested",
  TASK_CANCELLED:            "Task cancelled",
  TASK_RETRYING:             "Retrying task…",
  TASK_COMPLETED:            "Task completed",
  TASK_FAILED:               "Task failed",
  TASK_WORKER_LOST:          "Task worker disconnected — recovering…",
  TASK_PERMISSION_BLOCKED:   "Task blocked — permission required",
  TASK_CONFLICT_DETECTED:    "Conflict detected — waiting for input",
  TASK_REPLAN_REQUIRED:      "Task needs re-planning",
});

// ── AgentEventEmitter ─────────────────────────────────────────────────────
class AgentEventEmitter {
  constructor() {
    this._listeners = new Map();
    this._eventLog  = []; // In-memory log for current request trace
  }

  /**
   * Subscribe to an event type.
   * @param {string}   eventType
   * @param {Function} handler
   * @returns {Function} — unsubscribe function
   */
  on(eventType, handler) {
    if (!this._listeners.has(eventType)) {
      this._listeners.set(eventType, new Set());
    }
    this._listeners.get(eventType).add(handler);
    return () => this.off(eventType, handler);
  }

  /**
   * Unsubscribe from an event type.
   */
  off(eventType, handler) {
    const handlers = this._listeners.get(eventType);
    if (handlers) handlers.delete(handler);
  }

  /**
   * Emit an event with safe metadata.
   * @param {string} eventType  — AGENT_EVENTS value
   * @param {object} payload    — Operational metadata (NO secrets)
   */
  emit(eventType, payload = {}) {
    const event = {
      type:      eventType,
      timestamp: new Date().toISOString(),
      label:     EVENT_UI_LABELS[eventType] || eventType,
      ...payload,
    };

    // Append to in-memory log for this request
    this._eventLog.push(event);

    // Invoke registered handlers
    const handlers = this._listeners.get(eventType);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(event);
        } catch (err) {
          // Never let a handler crash the runtime
          console.error(`[AgentEvent] Handler error for ${eventType}:`, err.message);
        }
      }
    }

    return event;
  }

  /**
   * Get the full event log for this emitter instance (current request trace).
   * Used by diagnostic endpoint and AgentTracer.
   */
  getLog() {
    return [...this._eventLog];
  }

  /**
   * Reset the log (e.g. between requests when emitter is reused).
   */
  resetLog() {
    this._eventLog = [];
  }
}

module.exports = { AGENT_EVENTS, EVENT_UI_LABELS, AgentEventEmitter };
