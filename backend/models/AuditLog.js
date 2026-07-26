/**
 * models/AuditLog.js — Enterprise audit trail for all operations.
 *
 * Logs: uploads, auto-fill runs, manual edits, exports, template updates,
 *       knowledge updates, AI decisions, queue processing, conflict resolutions.
 *
 * Append-only by design — records are never updated or deleted under
 * normal operations.
 */
const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    userId:      { type: String, required: true, index: true },
    instituteId: { type: String, default: "", index: true },
    username:    { type: String, default: "" },
    role:        { type: String, default: "" },

    action: {
      type: String,
      required: true,
      enum: [
        "upload",
        "auto_fill",
        "manual_fill",
        "export",
        "template_update",
        "knowledge_update",
        "ai_decision",
        "module_generated",
        "conflict_resolved",
        "queue_processed",
        "queue_failed",
        "queue_retry",
        "notification_sent",
        "session_recovered",
        "record_draft_saved",
        "record_submitted",
        "record_approved",
        "record_rejected",
      ],
      index: true,
    },

    // What happened
    description: { type: String, default: "" },

    // Structured context (moduleId, fieldCount, confidence, etc.)
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Success or failure
    success: { type: Boolean, default: true },

    // Duration in ms (for performance tracking)
    durationMs: { type: Number, default: 0 },

    // IP address (optional, for security audits)
    ipAddress: { type: String, default: "" },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // append-only
  }
);

// Fast queries for dashboard and audit trail
auditLogSchema.index({ instituteId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, success: 1, createdAt: -1 });

module.exports = mongoose.model("AuditLog", auditLogSchema);
