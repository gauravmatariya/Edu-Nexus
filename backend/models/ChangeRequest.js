/**
 * models/ChangeRequest.js — Operational governance approval workflow.
 *
 * All significant changes to production — configuration, schema migrations,
 * AI model upgrades, dependency updates, security patches — must go through
 * a formal change request with review and approval before execution.
 */

const mongoose = require("mongoose");

const changeRequestSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────────────────────────────
    title:       { type: String, required: true, trim: true },
    description: { type: String, required: true },
    type: {
      type:     String,
      required: true,
      enum: [
        "config_change",
        "schema_migration",
        "ai_model_upgrade",
        "dependency_update",
        "security_patch",
        "infrastructure_change",
        "feature_enablement",
        "data_migration",
        "rollback",
        "other",
      ],
      index: true,
    },

    // ── Impact Assessment ─────────────────────────────────────────────────
    impact: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
    affectedServices:     [{ type: String }],   // ["backend", "ai-backend", "database"]
    affectedInstitutions: [{ type: String }],   // institutionIds or ["all"]
    breakingChange:       { type: Boolean, default: false },
    requiresDowntime:     { type: Boolean, default: false },
    estimatedDuration:    { type: String },     // e.g. "15 minutes"

    // ── Workflow state ────────────────────────────────────────────────────
    status: {
      type:    String,
      enum:    ["draft", "pending_review", "approved", "rejected", "in_progress", "completed", "cancelled"],
      default: "draft",
      index:   true,
    },

    // ── Actors ────────────────────────────────────────────────────────────
    requestedBy: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      "User",
      required: true,
    },
    requestedAt: { type: Date, default: Date.now, index: true },

    reviewers: [
      {
        userId:     { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        reviewedAt: { type: Date },
        decision:   { type: String, enum: ["approved", "rejected", "pending"], default: "pending" },
        comments:   { type: String },
      },
    ],

    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date },
    rejectionReason: { type: String },

    // ── Execution ─────────────────────────────────────────────────────────
    plannedAt:   { type: Date },
    executedAt:  { type: Date },
    executedBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    completedAt: { type: Date },

    // ── Rollback plan (mandatory for high/critical impact) ─────────────────
    rollbackPlan: { type: String },
    rollbackTested: { type: Boolean, default: false },

    // ── Post-change validation ─────────────────────────────────────────────
    validationSteps: [{ type: String }],
    validationResults: { type: Object, default: {} },

    // ── Linked records ────────────────────────────────────────────────────
    deploymentRecordId: { type: mongoose.Schema.Types.ObjectId, ref: "DeploymentRecord" },
    relatedChangeIds:   [{ type: mongoose.Schema.Types.ObjectId, ref: "ChangeRequest" }],

    // ── Metadata ──────────────────────────────────────────────────────────
    tags:  [{ type: String }],
    notes: { type: String },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Compound indexes
changeRequestSchema.index({ status: 1, requestedAt: -1 });
changeRequestSchema.index({ type: 1, status: 1 });
changeRequestSchema.index({ impact: 1, status: 1 });

// Validate rollback plan exists for high/critical changes
changeRequestSchema.pre("save", function (next) {
  if (
    this.isModified("status") &&
    this.status === "pending_review" &&
    ["high", "critical"].includes(this.impact) &&
    !this.rollbackPlan
  ) {
    return next(new Error("High/critical impact changes require a rollback plan before submission."));
  }
  next();
});

module.exports = mongoose.model("ChangeRequest", changeRequestSchema);
