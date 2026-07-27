/**
 * models/ProcessingJob.js — Enterprise background job model.
 *
 * Phase 10 additions:
 *  - priority    (0=critical, 1=high, 2=normal, 3=low)
 *  - dependsOn[] (job dependency chains)
 *  - deadLetterReason (jobs beyond maxRetries)
 *  - cancelledAt, cancelledBy
 *  - workerNode  (multi-instance readiness)
 */

const mongoose = require("mongoose");

const processingJobSchema = new mongoose.Schema(
  {
    // ── Owner ─────────────────────────────────────────────────────────────
    userId:      { type: String, required: true, index: true },
    instituteId: { type: String, default: "", index: true },
    username:    { type: String, default: "" },

    // ── Job Configuration ─────────────────────────────────────────────────
    type: {
      type: String,
      required: true,
      enum: [
        "template_analysis",
        "auto_fill",
        "export",
        "bulk_process",
        "module_generation",
        "analytics_refresh",
        "backup",
        "report_generation",
        "knowledge_index",
        "notification_batch",
      ],
    },

    // ── Priority (lower = higher priority) ────────────────────────────────
    priority: {
      type:    Number,
      default: 2, // 0=critical, 1=high, 2=normal, 3=low
      min:     0,
      max:     3,
      index:   true,
    },

    // ── Status ────────────────────────────────────────────────────────────
    status: {
      type:    String,
      enum:    ["waiting", "processing", "completed", "failed", "cancelled", "dead_letter"],
      default: "waiting",
      index:   true,
    },

    // ── Progress ─────────────────────────────────────────────────────────
    progress:     { type: Number, default: 0, min: 0, max: 100 },
    currentStage: { type: String, default: "" },
    stages:       { type: [String], default: [] },

    // ── Input / Output ────────────────────────────────────────────────────
    input:  { type: mongoose.Schema.Types.Mixed, default: {} },
    output: { type: mongoose.Schema.Types.Mixed, default: {} },
    error:  { type: String, default: "" },

    // ── Timing ───────────────────────────────────────────────────────────
    startedAt:   { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs:  { type: Number, default: 0 },

    // ── Retry ────────────────────────────────────────────────────────────
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },

    // ── Dead Letter ──────────────────────────────────────────────────────
    deadLetterReason: { type: String, default: null },

    // ── Cancellation ─────────────────────────────────────────────────────
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: String, default: null },

    // ── Job Dependencies ─────────────────────────────────────────────────
    // Job will not start until all listed parent jobs are "completed"
    dependsOn: [{ type: mongoose.Schema.Types.ObjectId, ref: "ProcessingJob" }],

    // ── Worker Tracking (multi-instance ready) ────────────────────────────
    workerNode: { type: String, default: "" },
  },
  { timestamps: true }
);

// ── Compound indexes for efficient queue queries ──────────────────────────
processingJobSchema.index({ status: 1, priority: 1, createdAt: 1 }); // Worker poll
processingJobSchema.index({ userId: 1, createdAt: -1 });              // User job list
processingJobSchema.index({ instituteId: 1, status: 1 });             // Institute stats
processingJobSchema.index({ startedAt: 1, status: 1 });               // Stale job detection

module.exports = mongoose.model("ProcessingJob", processingJobSchema);
