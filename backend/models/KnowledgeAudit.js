/**
 * KnowledgeAudit.js — Immutable audit log for knowledge changes.
 *
 * Every create, update, archive, or purge of a KnowledgeRecord
 * generates an audit entry. This log is append-only and cannot
 * be modified or deleted under normal operations.
 */
const mongoose = require("mongoose");

const knowledgeAuditSchema = new mongoose.Schema(
  {
    knowledgeRecordId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "KnowledgeRecord",
      required: true,
      index: true,
    },
    action: {
      type: String,
      enum: ["create", "update", "archive", "restore", "purge"],
      required: true,
    },

    // ── Change Details ──────────────────────────────────────────────
    fieldName:  { type: String, default: "" },
    oldValue:   { type: mongoose.Schema.Types.Mixed, default: null },
    newValue:   { type: mongoose.Schema.Types.Mixed, default: null },
    version:    { type: Number, default: 1 },

    // ── Actor ───────────────────────────────────────────────────────
    performedBy: { type: String, required: true },  // userUUID
    username:    { type: String, default: "" },
    role:        { type: String, default: "" },
    ipAddress:   { type: String, default: "" },

    // ── Context ─────────────────────────────────────────────────────
    instituteId: { type: String, default: "", index: true },
    moduleId:    { type: String, default: "" },
    reason:      { type: String, default: "" },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },  // append-only: no updatedAt
  }
);

// Fast lookups for audit trail
knowledgeAuditSchema.index({ instituteId: 1, performedBy: 1, createdAt: -1 });
knowledgeAuditSchema.index({ knowledgeRecordId: 1, createdAt: -1 });

module.exports = mongoose.model("KnowledgeAudit", knowledgeAuditSchema);
