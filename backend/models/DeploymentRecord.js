/**
 * models/DeploymentRecord.js — Immutable deployment history.
 *
 * Every production deployment, rollback, and migration execution
 * is recorded here for full operational auditability.
 */

const mongoose = require("mongoose");

const deploymentRecordSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────────────────────────────
    sha: {
      type:     String,
      required: true,
      index:    true,
    },
    version: {
      type:    String,
      default: "1.0.0",
    },
    environment: {
      type:     String,
      enum:     ["development", "staging", "production"],
      required: true,
      index:    true,
    },

    // ── Deployment metadata ───────────────────────────────────────────────
    deployedBy:   { type: String, required: true },   // GitHub actor or user ID
    deployedAt:   { type: Date,   default: Date.now, index: true },
    services:     [{ type: String }],                  // ["backend", "ai-backend"]
    migrationIds: [{ type: String }],                  // Applied migration IDs

    // ── Outcome ───────────────────────────────────────────────────────────
    status: {
      type:    String,
      enum:    ["deploying", "success", "failed", "rolled_back"],
      default: "deploying",
      index:   true,
    },
    healthCheckResult: {
      type:    String,
      enum:    ["pass", "fail", "skipped", "pending"],
      default: "pending",
    },
    healthCheckDetails: { type: Object, default: {} },

    // ── Governance ────────────────────────────────────────────────────────
    approvedBy:     { type: String },
    approvedAt:     { type: Date },
    changeRequestId: { type: mongoose.Schema.Types.ObjectId, ref: "ChangeRequest" },

    // ── Rollback information ──────────────────────────────────────────────
    rollbackSha:   { type: String },
    rollbackAt:    { type: Date },
    rollbackBy:    { type: String },
    rollbackReason: { type: String },

    // ── CI/CD metadata ────────────────────────────────────────────────────
    workflowRunId: { type: String },
    notes:         { type: String },
  },
  {
    timestamps: false,   // Using deployedAt manually
    versionKey: false,
  }
);

// Compound index for environment + recency queries
deploymentRecordSchema.index({ environment: 1, deployedAt: -1 });

// Prevent accidental modification of deployment records
deploymentRecordSchema.pre("save", function (next) {
  if (!this.isNew && this.isModified("sha")) {
    return next(new Error("Deployment SHA is immutable after creation."));
  }
  next();
});

module.exports = mongoose.model("DeploymentRecord", deploymentRecordSchema);
