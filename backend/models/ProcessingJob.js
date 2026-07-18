/**
 * models/ProcessingJob.js — Queue system for heavy background operations.
 *
 * Supports: template analysis, auto-fill batches, exports, bulk processing.
 * Each job tracks its status, progress, retry count, and stage details.
 */
const mongoose = require("mongoose");

const processingJobSchema = new mongoose.Schema(
  {
    userId:      { type: String, required: true, index: true },
    instituteId: { type: String, default: "", index: true },
    username:    { type: String, default: "" },

    type: {
      type: String,
      required: true,
      enum: [
        "template_analysis",
        "auto_fill",
        "export",
        "bulk_process",
        "module_generation",
      ],
      index: true,
    },

    status: {
      type: String,
      default: "waiting",
      enum: ["waiting", "processing", "completed", "failed"],
      index: true,
    },

    // Progress tracking
    progress:     { type: Number, default: 0, min: 0, max: 100 },
    currentStage: { type: String, default: "" },
    stages:       [{ type: String }],

    // Timing
    startedAt:   { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs:  { type: Number, default: 0 },

    // Input data (moduleId, fields, file reference, etc.)
    input: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Output data (results, file path, etc.)
    output: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Error details
    error:      { type: String, default: "" },
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
  },
  {
    timestamps: true,
  }
);

// Fast queries for queue views
processingJobSchema.index({ status: 1, createdAt: 1 });
processingJobSchema.index({ userId: 1, status: 1, createdAt: -1 });
processingJobSchema.index({ instituteId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("ProcessingJob", processingJobSchema);
