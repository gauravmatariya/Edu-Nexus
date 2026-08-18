/**
 * agent/tasks/AgentTaskStateMachine.js — Deterministic 25-state FSM for AgentTask.
 *
 * Step 11: Task State Machine.
 *
 * CRITICAL RULE: The LLM NEVER directly sets task.status.
 * ALL transitions go through this module. Only trusted runtime code calls transition().
 *
 * Completion logic (not LLM-driven):
 *   action_result.success + verification.passed + all_steps_complete → COMPLETED
 *   action_result.partial                                             → PARTIALLY_COMPLETED
 *   verification.unavailable                                         → COMPLETED_WITH_WARNINGS
 *   permission_denied                                                → BLOCKED / FAILED
 */

"use strict";

const AgentTask  = require("../../models/AgentTask");
const AgentTaskEvent = require("../../models/AgentTaskEvent");
const logger     = require("../../utils/logger");

// ── State Aliases ─────────────────────────────────────────────────────────
const S = Object.freeze({
  CREATED:                  "CREATED",
  QUEUED:                   "QUEUED",
  INITIALIZING:             "INITIALIZING",
  PLANNING:                 "PLANNING",
  READY:                    "READY",
  RUNNING:                  "RUNNING",
  PAUSING:                  "PAUSING",
  PAUSED:                   "PAUSED",
  RESUMING:                 "RESUMING",
  WAITING_FOR_INPUT:        "WAITING_FOR_INPUT",
  WAITING_FOR_CONFIRMATION: "WAITING_FOR_CONFIRMATION",
  WAITING_FOR_RESOURCE:     "WAITING_FOR_RESOURCE",
  VERIFYING:                "VERIFYING",
  REPAIRING:                "REPAIRING",
  COMPLETED:                "COMPLETED",
  COMPLETED_WITH_WARNINGS:  "COMPLETED_WITH_WARNINGS",
  PARTIALLY_COMPLETED:      "PARTIALLY_COMPLETED",
  FAILED:                   "FAILED",
  CANCEL_REQUESTED:         "CANCEL_REQUESTED",
  CANCELLED:                "CANCELLED",
  EXPIRED:                  "EXPIRED",
  BLOCKED:                  "BLOCKED",
  WORKER_LOST:              "WORKER_LOST",
  REPLAN_REQUIRED:          "REPLAN_REQUIRED",
  CONFLICT_DETECTED:        "CONFLICT_DETECTED",
});

// ── Legal Transition Table ────────────────────────────────────────────────
// Each state maps to the set of states it CAN transition to.
const LEGAL_TRANSITIONS = Object.freeze({
  [S.CREATED]:                  [S.QUEUED,            S.CANCELLED,       S.FAILED],
  [S.QUEUED]:                   [S.INITIALIZING,      S.CANCELLED,       S.FAILED],
  [S.INITIALIZING]:             [S.PLANNING,          S.RUNNING,         S.FAILED, S.CANCELLED],
  [S.PLANNING]:                 [S.READY,             S.FAILED,          S.CANCELLED, S.WAITING_FOR_INPUT],
  [S.READY]:                    [S.RUNNING,           S.CANCELLED,       S.WAITING_FOR_CONFIRMATION],
  [S.RUNNING]:                  [
    S.PAUSING, S.WAITING_FOR_INPUT, S.WAITING_FOR_CONFIRMATION,
    S.WAITING_FOR_RESOURCE, S.VERIFYING, S.COMPLETED,
    S.COMPLETED_WITH_WARNINGS, S.PARTIALLY_COMPLETED,
    S.FAILED, S.CANCEL_REQUESTED, S.BLOCKED, S.CONFLICT_DETECTED, S.REPLAN_REQUIRED,
  ],
  [S.PAUSING]:                  [S.PAUSED,            S.FAILED,          S.CANCEL_REQUESTED],
  [S.PAUSED]:                   [S.RESUMING,          S.CANCELLED,       S.EXPIRED],
  [S.RESUMING]:                 [S.RUNNING,           S.FAILED,          S.BLOCKED, S.WAITING_FOR_CONFIRMATION],
  [S.WAITING_FOR_INPUT]:        [S.RUNNING,           S.RESUMING,        S.CANCELLED, S.EXPIRED],
  [S.WAITING_FOR_CONFIRMATION]: [S.RUNNING,           S.RESUMING,        S.CANCELLED, S.EXPIRED, S.FAILED],
  [S.WAITING_FOR_RESOURCE]:     [S.RUNNING,           S.RESUMING,        S.FAILED,    S.CANCELLED],
  [S.VERIFYING]:                [S.COMPLETED,         S.COMPLETED_WITH_WARNINGS, S.PARTIALLY_COMPLETED, S.FAILED, S.REPAIRING],
  [S.REPAIRING]:                [S.RUNNING,           S.FAILED,          S.PARTIALLY_COMPLETED],
  [S.WORKER_LOST]:              [S.RESUMING,          S.FAILED,          S.CANCELLED],
  [S.CONFLICT_DETECTED]:        [S.REPLAN_REQUIRED,   S.WAITING_FOR_INPUT, S.CANCELLED, S.FAILED],
  [S.REPLAN_REQUIRED]:          [S.PLANNING,          S.CANCELLED,       S.FAILED],
  [S.CANCEL_REQUESTED]:         [S.CANCELLED,         S.PARTIALLY_COMPLETED],
  // Terminal states — no further transitions
  [S.COMPLETED]:                [],
  [S.COMPLETED_WITH_WARNINGS]:  [],
  [S.PARTIALLY_COMPLETED]:      [],
  [S.FAILED]:                   [],
  [S.CANCELLED]:                [],
  [S.EXPIRED]:                  [],
  [S.BLOCKED]:                  [],
});

// ── Terminal states set ───────────────────────────────────────────────────
const TERMINAL_STATES = new Set([
  S.COMPLETED,
  S.COMPLETED_WITH_WARNINGS,
  S.PARTIALLY_COMPLETED,
  S.FAILED,
  S.CANCELLED,
  S.EXPIRED,
  S.BLOCKED,
]);

// ── State Machine ─────────────────────────────────────────────────────────
class AgentTaskStateMachine {
  /**
   * Check if a transition is legal.
   */
  static canTransition(currentStatus, newStatus) {
    const allowed = LEGAL_TRANSITIONS[currentStatus];
    return Array.isArray(allowed) && allowed.includes(newStatus);
  }

  /**
   * Perform a validated status transition and persist to DB.
   * This is the ONLY function that should change task.status.
   *
   * @param {string} taskId
   * @param {string} currentStatus — expected current status (optimistic concurrency check)
   * @param {string} newStatus     — target status
   * @param {object} [updates]     — additional fields to $set alongside status
   * @param {object} [meta]        — { userId, reason } for event logging
   * @returns {Document|null}      — updated task document, or null if precondition failed
   */
  static async transition(taskId, currentStatus, newStatus, updates = {}, meta = {}) {
    if (!AgentTaskStateMachine.canTransition(currentStatus, newStatus)) {
      throw new Error(
        `[AgentTaskFSM] Illegal transition: ${currentStatus} → ${newStatus} (task: ${taskId})`
      );
    }

    const now = new Date();
    const setFields = { status: newStatus, updated_at: now, ...updates };

    // Set timing fields for specific transitions
    if (newStatus === S.RUNNING    && currentStatus === S.INITIALIZING) setFields.started_at  = now;
    if (newStatus === S.PAUSED)     setFields.paused_at    = now;
    if (newStatus === S.COMPLETED || newStatus === S.COMPLETED_WITH_WARNINGS
     || newStatus === S.PARTIALLY_COMPLETED)                             setFields.completed_at = now;
    if (newStatus === S.FAILED)     setFields.failed_at    = now;

    // Atomic update with currentStatus check (optimistic concurrency)
    const updated = await AgentTask.findOneAndUpdate(
      { _id: taskId, status: currentStatus },
      { $set: setFields },
      { new: true }
    );

    if (!updated) {
      // Precondition failed — task was modified concurrently
      logger.warn("[AgentTaskFSM] Transition precondition failed (concurrent modification?)", {
        taskId, expectedStatus: currentStatus, newStatus,
      });
      return null;
    }

    // Append event log
    if (meta.userId) {
      AgentTaskEvent.append(taskId, meta.userId, _statusToEvent(newStatus), {
        from:   currentStatus,
        to:     newStatus,
        reason: meta.reason || null,
      }).catch(() => {});
    }

    logger.info("[AgentTaskFSM] Transition", { taskId, from: currentStatus, to: newStatus });
    return updated;
  }

  /**
   * Transition if valid — silently returns false if transition not allowed.
   * Use when you don't want to throw on illegal transitions.
   */
  static async transitionIfValid(taskId, currentStatus, newStatus, updates = {}, meta = {}) {
    if (!AgentTaskStateMachine.canTransition(currentStatus, newStatus)) {
      return false;
    }
    const result = await AgentTaskStateMachine.transition(taskId, currentStatus, newStatus, updates, meta);
    return result !== null;
  }

  /**
   * Mark task as EXPIRED (used by cleanup job).
   */
  static async expire(taskId, userId) {
    const task = await AgentTask.findById(taskId);
    if (!task) return;
    if (TERMINAL_STATES.has(task.status)) return;
    if (!AgentTaskStateMachine.canTransition(task.status, S.EXPIRED)) return;

    await AgentTaskStateMachine.transition(taskId, task.status, S.EXPIRED, {}, { userId, reason: "TTL expired" });
  }

  static isTerminal(status) { return TERMINAL_STATES.has(status); }
  static states() { return S; }
}

// ── Map status → event type ───────────────────────────────────────────────
function _statusToEvent(status) {
  const { TASK_EVENT_TYPES } = require("../../models/AgentTaskEvent");
  const map = {
    [S.RUNNING]:                  TASK_EVENT_TYPES.TASK_STARTED,
    [S.PAUSED]:                   TASK_EVENT_TYPES.TASK_PAUSED,
    [S.RESUMING]:                 TASK_EVENT_TYPES.TASK_RESUMED,
    [S.WAITING_FOR_INPUT]:        TASK_EVENT_TYPES.TASK_WAITING_INPUT,
    [S.WAITING_FOR_CONFIRMATION]: TASK_EVENT_TYPES.TASK_WAITING_CONFIRMATION,
    [S.WAITING_FOR_RESOURCE]:     TASK_EVENT_TYPES.TASK_WAITING_RESOURCE,
    [S.CANCEL_REQUESTED]:         TASK_EVENT_TYPES.TASK_CANCEL_REQUESTED,
    [S.CANCELLED]:                TASK_EVENT_TYPES.TASK_CANCELLED,
    [S.COMPLETED]:                TASK_EVENT_TYPES.TASK_COMPLETED,
    [S.COMPLETED_WITH_WARNINGS]:  TASK_EVENT_TYPES.TASK_COMPLETED,
    [S.PARTIALLY_COMPLETED]:      TASK_EVENT_TYPES.TASK_COMPLETED,
    [S.FAILED]:                   TASK_EVENT_TYPES.TASK_FAILED,
    [S.WORKER_LOST]:              TASK_EVENT_TYPES.TASK_WORKER_LOST,
    [S.BLOCKED]:                  TASK_EVENT_TYPES.TASK_PERMISSION_BLOCKED,
    [S.CONFLICT_DETECTED]:        TASK_EVENT_TYPES.TASK_CONFLICT_DETECTED,
    [S.REPLAN_REQUIRED]:          TASK_EVENT_TYPES.TASK_REPLAN_REQUIRED,
  };
  return map[status] || TASK_EVENT_TYPES.TASK_STARTED;
}

module.exports = { AgentTaskStateMachine, TASK_STATES: S, TERMINAL_STATES, LEGAL_TRANSITIONS };
