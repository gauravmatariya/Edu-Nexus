/**
 * models/AgentTask.js — Persistent long-running agent task model.
 *
 * Step 11: Agentic Automation + Long-Running Tasks.
 *
 * Lifecycle states (25):
 *   CREATED → QUEUED → INITIALIZING → PLANNING → READY → RUNNING
 *   → PAUSING → PAUSED → RESUMING
 *   → WAITING_FOR_INPUT → WAITING_FOR_CONFIRMATION → WAITING_FOR_RESOURCE
 *   → VERIFYING → REPAIRING
 *   → COMPLETED → COMPLETED_WITH_WARNINGS → PARTIALLY_COMPLETED
 *   → FAILED → CANCEL_REQUESTED → CANCELLED → EXPIRED → BLOCKED
 *   → WORKER_LOST → REPLAN_REQUIRED → CONFLICT_DETECTED
 *
 * SECURITY:
 *   - Status transitions are driven ONLY by AgentTaskStateMachine (never by LLM)
 *   - owner/plan/budget fields are server-managed; never accepted from client body
 *   - All queries MUST include userId to prevent cross-user data access
 */

"use strict";

const mongoose = require("mongoose");

// ── Task Status Enum ──────────────────────────────────────────────────────
const AGENT_TASK_STATUSES = [
  "CREATED",
  "QUEUED",
  "INITIALIZING",
  "PLANNING",
  "READY",
  "RUNNING",
  "PAUSING",
  "PAUSED",
  "RESUMING",
  "WAITING_FOR_INPUT",
  "WAITING_FOR_CONFIRMATION",
  "WAITING_FOR_RESOURCE",
  "VERIFYING",
  "REPAIRING",
  "COMPLETED",
  "COMPLETED_WITH_WARNINGS",
  "PARTIALLY_COMPLETED",
  "FAILED",
  "CANCEL_REQUESTED",
  "CANCELLED",
  "EXPIRED",
  "BLOCKED",
  "WORKER_LOST",
  "REPLAN_REQUIRED",
  "CONFLICT_DETECTED",
];

// ── Execution Modes ───────────────────────────────────────────────────────
const EXECUTION_MODES = ["INTERACTIVE", "BACKGROUND", "RESUMABLE", "SCHEDULED"];

// ── Priority ──────────────────────────────────────────────────────────────
const TASK_PRIORITIES = ["LOW", "NORMAL", "HIGH"];

// ── Progress sub-schema ───────────────────────────────────────────────────
const progressSchema = new mongoose.Schema(
  {
    completed_units: { type: Number, default: 0, min: 0 },
    total_units:     { type: Number, default: 0, min: 0 },
    percentage:      { type: Number, default: 0, min: 0, max: 100 },
    current_stage:   { type: String, default: "" },
    is_indeterminate:{ type: Boolean, default: false }, // true when total unknown
  },
  { _id: false }
);

// ── Batch config sub-schema ───────────────────────────────────────────────
const batchConfigSchema = new mongoose.Schema(
  {
    batch_size:        { type: Number, default: 50 },
    total_batches:     { type: Number, default: 0 },
    completed_batches: { type: Number, default: 0 },
    failed_batches:    { type: Number, default: 0 },
  },
  { _id: false }
);

// ── Resource usage sub-schema ─────────────────────────────────────────────
const resourceUsageSchema = new mongoose.Schema(
  {
    model_calls:        { type: Number, default: 0 },
    tool_calls:         { type: Number, default: 0 },
    provider_fallbacks: { type: Number, default: 0 },
    estimated_tokens:   { type: Number, default: 0 },
    repair_attempts:    { type: Number, default: 0 },
  },
  { _id: false }
);

// ── Confirmation state sub-schema ─────────────────────────────────────────
const confirmationStateSchema = new mongoose.Schema(
  {
    confirmation_id: { type: String, default: null },
    plan_id:         { type: String, default: null },
    action_hash:     { type: String, default: null }, // SHA-256 of action fingerprint
    issued_at:       { type: Date, default: null },
    expires_at:      { type: Date, default: null },
    confirmed_at:    { type: Date, default: null },
    confirmed_by:    { type: String, default: null },
    is_valid:        { type: Boolean, default: false },
  },
  { _id: false }
);

// ── Pending question sub-schema ───────────────────────────────────────────
const pendingQuestionSchema = new mongoose.Schema(
  {
    question_id:     { type: String, default: null },
    question:        { type: String, default: null },
    context_summary: { type: String, default: null }, // Brief context, NOT raw prompt
    expected_format: { type: String, default: "text" }, // text | choice | boolean
    choices:         { type: [String], default: [] },
    asked_at:        { type: Date, default: null },
    expires_at:      { type: Date, default: null },
    answered_at:     { type: Date, default: null },
    answer:          { type: String, default: null },
  },
  { _id: false }
);

// ── Artifact reference sub-schema ─────────────────────────────────────────
const artifactRefSchema = new mongoose.Schema(
  {
    artifact_id:         { type: String, required: true },
    label:               { type: String, default: "" },
    batch_id:            { type: String, default: null },
    status:              { type: String, enum: ["pending", "generating", "completed", "failed"], default: "pending" },
    verification_status: { type: String, enum: ["unverified", "verified", "failed", "skipped"], default: "unverified" },
    created_at:          { type: Date, default: Date.now },
  },
  { _id: false }
);

// ── Main AgentTask schema ─────────────────────────────────────────────────
const agentTaskSchema = new mongoose.Schema(
  {
    // ── Ownership (REQUIRED for isolation) ────────────────────────────────
    user_id:      { type: String, required: true, index: true },
    institute_id: { type: String, default: "",    index: true },

    // ── Session linkage ───────────────────────────────────────────────────
    session_id:      { type: String, default: null },
    conversation_id: { type: String, default: null },
    request_id:      { type: String, default: null }, // originating request

    // ── Goal + Plan ───────────────────────────────────────────────────────
    goal:         { type: String, required: true, maxlength: 500 },
    plan_id:      { type: String, default: null },
    plan_version: { type: String, default: null }, // hash of plan for change detection
    // plan_snapshot: intentionally NOT stored (no raw prompts/chain-of-thought)

    // ── Status ────────────────────────────────────────────────────────────
    status: {
      type:    String,
      enum:    AGENT_TASK_STATUSES,
      default: "CREATED",
      index:   true,
    },

    // ── Priority (server-set only — not user-controllable) ─────────────────
    priority: {
      type:    String,
      enum:    TASK_PRIORITIES,
      default: "NORMAL",
      index:   true,
    },

    // ── Execution mode ────────────────────────────────────────────────────
    execution_mode: {
      type:    String,
      enum:    EXECUTION_MODES,
      default: "INTERACTIVE",
    },

    // ── Progress ──────────────────────────────────────────────────────────
    progress: { type: progressSchema, default: () => ({}) },

    // ── Step tracking ─────────────────────────────────────────────────────
    current_step_id:  { type: String, default: null },
    total_steps:      { type: Number, default: 0 },
    completed_steps:  { type: Number, default: 0 },

    // ── Retry + Repair ────────────────────────────────────────────────────
    retry_count:  { type: Number, default: 0 },
    repair_count: { type: Number, default: 0 },
    max_retries:  { type: Number, default: 3 },

    // ── Budget caps (server-managed; LLM cannot increase) ─────────────────
    max_model_calls: { type: Number, default: 100 },
    max_tool_calls:  { type: Number, default: 200 },

    // ── Checkpoint ────────────────────────────────────────────────────────
    checkpoint_id: { type: String, default: null }, // ref to latest AgentTaskCheckpoint

    // ── Worker + Lease ────────────────────────────────────────────────────
    worker_id:          { type: String, default: null },
    worker_lease_until: { type: Date,   default: null },
    heartbeat_at:       { type: Date,   default: null },

    // ── Confirmation gate ─────────────────────────────────────────────────
    requires_confirmation: { type: Boolean, default: false },
    confirmation_state:    { type: confirmationStateSchema, default: () => ({}) },

    // ── User input gate ───────────────────────────────────────────────────
    requires_input:   { type: Boolean, default: false },
    pending_question: { type: pendingQuestionSchema, default: () => ({}) },

    // ── Batch processing ──────────────────────────────────────────────────
    batch_config: { type: batchConfigSchema, default: () => ({}) },

    // ── Resource usage tracking ───────────────────────────────────────────
    resource_usage: { type: resourceUsageSchema, default: () => ({}) },

    // ── Artifacts ─────────────────────────────────────────────────────────
    artifact_refs: { type: [artifactRefSchema], default: [] },

    // ── Result ────────────────────────────────────────────────────────────
    result_summary: { type: String, default: null },
    warnings:       { type: [String], default: [] },
    failure_reason: { type: String, default: null }, // user-safe message (NO stack traces)

    // ── Idempotency (prevents duplicate task creation) ────────────────────
    idempotency_key: { type: String, default: null }, // unique+sparse index defined below

    // ── Timing ────────────────────────────────────────────────────────────
    started_at:   { type: Date, default: null },
    paused_at:    { type: Date, default: null },
    completed_at: { type: Date, default: null },
    failed_at:    { type: Date, default: null },

    // ── TTL (MongoDB auto-expiry) ─────────────────────────────────────────
    // Completed tasks: 90 days. WAITING tasks: 7 days (configurable per task).
    expires_at: {
      type:  Date,
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    collection: "agent_tasks",
  }
);

// ── Compound indexes ──────────────────────────────────────────────────────
agentTaskSchema.index({ user_id: 1, status: 1, created_at: -1 });    // User task list
agentTaskSchema.index({ status: 1, priority: 1, created_at: 1 });    // Worker poll
agentTaskSchema.index({ worker_id: 1, worker_lease_until: 1 });      // Lease detection
agentTaskSchema.index({ user_id: 1, institute_id: 1 });              // Scoped queries
agentTaskSchema.index({ idempotency_key: 1 }, { sparse: true, unique: true }); // Dedup

// ── Terminal states (no further transitions) ──────────────────────────────
agentTaskSchema.statics.TERMINAL_STATUSES = new Set([
  "COMPLETED",
  "COMPLETED_WITH_WARNINGS",
  "PARTIALLY_COMPLETED",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
]);

// ── Find task with ownership verification ─────────────────────────────────
agentTaskSchema.statics.findOwned = async function(taskId, userId) {
  if (!taskId || !userId) return null;
  return this.findOne({ _id: taskId, user_id: userId });
};

// ── Get active tasks for a user (for fairness/concurrency check) ──────────
agentTaskSchema.statics.getActiveCount = async function(userId) {
  return this.countDocuments({
    user_id: userId,
    status: { $in: ["QUEUED", "INITIALIZING", "PLANNING", "READY", "RUNNING", "RESUMING"] },
  });
};

module.exports = mongoose.model("AgentTask", agentTaskSchema);
module.exports.AGENT_TASK_STATUSES = AGENT_TASK_STATUSES;
module.exports.TASK_PRIORITIES     = TASK_PRIORITIES;
module.exports.EXECUTION_MODES     = EXECUTION_MODES;
