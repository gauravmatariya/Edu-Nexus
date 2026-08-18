/**
 * models/AgentTaskEvent.js — Event log for long-running agent tasks.
 *
 * Step 11: Task event stream.
 *
 * Events are appended throughout task execution for:
 *   1. Real-time SSE streaming to the frontend
 *   2. Task history and audit
 *   3. Observability (failure analysis, resume tracing)
 *
 * SECURITY:
 *   - Payload contains OPERATIONAL METADATA only
 *   - No passwords, tokens, API keys, raw DB records, or chain-of-thought
 *   - Transient progress events have short TTL (14 days)
 *   - Audit events (confirmation, permission checks) have longer TTL (90 days)
 */

"use strict";

const mongoose = require("mongoose");

// ── Task Event Types ──────────────────────────────────────────────────────
const TASK_EVENT_TYPES = Object.freeze({
  TASK_CREATED:               "TASK_CREATED",
  TASK_QUEUED:                "TASK_QUEUED",
  TASK_STARTED:               "TASK_STARTED",
  TASK_PROGRESS:              "TASK_PROGRESS",
  TASK_CHECKPOINT_CREATED:    "TASK_CHECKPOINT_CREATED",
  TASK_PAUSED:                "TASK_PAUSED",
  TASK_RESUMED:               "TASK_RESUMED",
  TASK_WAITING_INPUT:         "TASK_WAITING_INPUT",
  TASK_INPUT_RECEIVED:        "TASK_INPUT_RECEIVED",
  TASK_WAITING_CONFIRMATION:  "TASK_WAITING_CONFIRMATION",
  TASK_CONFIRMED:             "TASK_CONFIRMED",
  TASK_CONFIRMATION_EXPIRED:  "TASK_CONFIRMATION_EXPIRED",
  TASK_WAITING_RESOURCE:      "TASK_WAITING_RESOURCE",
  TASK_CANCEL_REQUESTED:      "TASK_CANCEL_REQUESTED",
  TASK_CANCELLED:             "TASK_CANCELLED",
  TASK_RETRYING:              "TASK_RETRYING",
  TASK_RECONCILING:           "TASK_RECONCILING",
  TASK_COMPLETED:             "TASK_COMPLETED",
  TASK_FAILED:                "TASK_FAILED",
  TASK_WORKER_LOST:           "TASK_WORKER_LOST",
  TASK_PERMISSION_BLOCKED:    "TASK_PERMISSION_BLOCKED",
  TASK_CONFLICT_DETECTED:     "TASK_CONFLICT_DETECTED",
  TASK_REPLAN_REQUIRED:       "TASK_REPLAN_REQUIRED",
  TASK_BATCH_COMPLETED:       "TASK_BATCH_COMPLETED",
  TASK_BATCH_FAILED:          "TASK_BATCH_FAILED",
});

// ── Audit events (long retention) ─────────────────────────────────────────
const AUDIT_EVENT_TYPES = new Set([
  "TASK_CREATED",
  "TASK_CANCELLED",
  "TASK_WAITING_CONFIRMATION",
  "TASK_CONFIRMED",
  "TASK_CONFIRMATION_EXPIRED",
  "TASK_PERMISSION_BLOCKED",
  "TASK_CONFLICT_DETECTED",
  "TASK_COMPLETED",
  "TASK_FAILED",
]);

// ── Schema ────────────────────────────────────────────────────────────────
const agentTaskEventSchema = new mongoose.Schema(
  {
    task_id:    { type: String, required: true, index: true },
    user_id:    { type: String, required: true, index: true },
    event_type: {
      type:     String,
      enum:     Object.values(TASK_EVENT_TYPES),
      required: true,
      index:    true,
    },

    // Payload: operational metadata only — NO secrets, NO model output
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Audit flag for retention policy
    is_audit: { type: Boolean, default: false, index: true },

    // TTL — set at creation based on event type:
    //   audit events: 90 days
    //   transient events: 14 days
    expires_at: {
      type:  Date,
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: { createdAt: "timestamp" },
    collection: "agent_task_events",
  }
);

// ── Compound indexes ──────────────────────────────────────────────────────
agentTaskEventSchema.index({ task_id: 1, timestamp: 1 });  // Chronological event log
agentTaskEventSchema.index({ user_id: 1, event_type: 1 }); // User event queries

// ── Static: append event ──────────────────────────────────────────────────
agentTaskEventSchema.statics.append = async function(taskId, userId, eventType, payload = {}) {
  const isAudit = AUDIT_EVENT_TYPES.has(eventType);
  const ttlDays = isAudit ? 90 : 14;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  return this.create({
    task_id:    taskId,
    user_id:    userId,
    event_type: eventType,
    payload:    payload || {},
    is_audit:   isAudit,
    expires_at: expiresAt,
  });
};

// ── Static: get recent events for a task (paginated) ─────────────────────
agentTaskEventSchema.statics.getTaskEvents = async function(taskId, userId, limit = 50, skip = 0) {
  return this.find({ task_id: taskId, user_id: userId })
    .sort({ timestamp: -1 })
    .skip(skip)
    .limit(Math.min(limit, 200))
    .lean();
};

module.exports = mongoose.model("AgentTaskEvent", agentTaskEventSchema);
module.exports.TASK_EVENT_TYPES = TASK_EVENT_TYPES;
module.exports.AUDIT_EVENT_TYPES = AUDIT_EVENT_TYPES;
