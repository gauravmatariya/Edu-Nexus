/**
 * models/AgentTaskCheckpoint.js — Persistent checkpoint for long-running agent tasks.
 *
 * Step 11: Checkpoint system.
 *
 * Checkpoints are saved at meaningful boundaries:
 *   - After each completed plan step
 *   - After each completed batch
 *   - Before pausing
 *   - Before waiting for user input/confirmation
 *   - After successful write actions
 *
 * A checkpoint allows a task to resume from the last safe state
 * rather than restarting from step 1.
 *
 * SECURITY: Checkpoints store structured task state and output refs ONLY.
 * RAW model prompts, chain-of-thought, and reasoning dumps are NEVER stored.
 */

"use strict";

const mongoose = require("mongoose");

// ── Batch state sub-schema ────────────────────────────────────────────────
const batchStateSchema = new mongoose.Schema(
  {
    batch_id:        { type: String, required: true },
    status:          { type: String, enum: ["completed", "partially_completed", "failed", "skipped"], default: "completed" },
    success_count:   { type: Number, default: 0 },
    fail_count:      { type: Number, default: 0 },
    skip_count:      { type: Number, default: 0 },
    idempotency_key: { type: String, required: true }, // taskId::batchId::actionType
    completed_at:    { type: Date, default: Date.now },
  },
  { _id: false }
);

// ── Step output sub-schema ────────────────────────────────────────────────
// Only stores compact output references, not raw model text
const stepOutputSchema = new mongoose.Schema(
  {
    step_id:     { type: String, required: true },
    output_type: { type: String, default: "reference" }, // reference | summary | artifact_ref
    ref:         { type: String, default: null },         // artifact_id or data key
    summary:     { type: String, default: null, maxlength: 500 }, // brief human-readable only
  },
  { _id: false }
);

// ── Verification result sub-schema ─────────────────────────────────────────
const verificationResultSchema = new mongoose.Schema(
  {
    step_id:      { type: String, default: null },
    batch_id:     { type: String, default: null },
    verified:     { type: Boolean, default: false },
    method:       { type: String, default: null },
    verified_at:  { type: Date, default: Date.now },
    notes:        { type: String, default: null, maxlength: 300 },
  },
  { _id: false }
);

// ── AgentTaskCheckpoint schema ────────────────────────────────────────────
const agentTaskCheckpointSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────────────────────────────
    checkpoint_id: { type: String, required: true, unique: true, index: true },
    task_id:       { type: String, required: true, index: true },
    user_id:       { type: String, required: true, index: true }, // for ownership

    // ── Plan snapshot ─────────────────────────────────────────────────────
    plan_version: { type: String, required: true }, // hash for change detection
    plan_id:      { type: String, default: null },

    // ── Step state ────────────────────────────────────────────────────────
    step_id:         { type: String, default: null }, // step that was running at checkpoint
    completed_steps: { type: [String], default: [] }, // step_ids that are done

    // ── Batch state ───────────────────────────────────────────────────────
    batch_states: { type: [batchStateSchema], default: [] },

    // ── Outputs (compact refs only — no raw model output) ─────────────────
    step_outputs: { type: [stepOutputSchema], default: [] },

    // ── Artifacts ─────────────────────────────────────────────────────────
    artifact_refs: { type: [String], default: [] }, // artifact_ids

    // ── Verification ──────────────────────────────────────────────────────
    verification_results: { type: [verificationResultSchema], default: [] },

    // ── Integrity ────────────────────────────────────────────────────────
    state_hash: { type: String, default: null }, // SHA-256 for tamper detection

    // ── Reason this checkpoint was created ────────────────────────────────
    reason: {
      type: String,
      enum: [
        "step_completed",
        "batch_completed",
        "pre_pause",
        "pre_input_wait",
        "pre_confirmation_wait",
        "post_write",
        "pre_repair",
        "worker_handoff",
      ],
      default: "step_completed",
    },

    // ── TTL ───────────────────────────────────────────────────────────────
    expires_at: {
      type:  Date,
      index: { expireAfterSeconds: 0 },
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    },
  },
  {
    timestamps: { createdAt: "created_at" },
    collection: "agent_task_checkpoints",
  }
);

// ── Compound indexes ──────────────────────────────────────────────────────
agentTaskCheckpointSchema.index({ task_id: 1, created_at: -1 }); // Latest checkpoint lookup
agentTaskCheckpointSchema.index({ user_id: 1, task_id: 1 });     // Ownership verification

// ── Static: load latest valid checkpoint for a task ───────────────────────
agentTaskCheckpointSchema.statics.findLatest = async function(taskId, userId) {
  if (!taskId || !userId) return null;
  return this.findOne({ task_id: taskId, user_id: userId })
    .sort({ created_at: -1 })
    .lean();
};

module.exports = mongoose.model("AgentTaskCheckpoint", agentTaskCheckpointSchema);
