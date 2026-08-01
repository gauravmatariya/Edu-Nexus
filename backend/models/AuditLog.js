/**
 * models/AuditLog.js — Enterprise tamper-evident audit trail.
 *
 * Phase 10 additions:
 *  - Expanded action enum covering all security & operational events
 *  - SHA-256 chain hashing (tamper-evident append-only log)
 *  - traceId, sessionId, method, path, userAgent fields
 *
 * Append-only by design — records are never updated or deleted.
 * Chain hash: each record hashes its own content + previous record's hash.
 */

const mongoose = require("mongoose");
const crypto   = require("crypto");

const auditLogSchema = new mongoose.Schema(
  {
    // ── Actor ──────────────────────────────────────────────────────────────
    userId:      { type: String, required: true, index: true },
    instituteId: { type: String, default: "", index: true },
    username:    { type: String, default: "" },
    role:        { type: String, default: "" },

    // ── Tracing ───────────────────────────────────────────────────────────
    traceId:   { type: String, default: "" },
    sessionId: { type: String, default: "" },

    // ── HTTP Context ──────────────────────────────────────────────────────
    method:    { type: String, default: "" },
    path:      { type: String, default: "" },
    userAgent: { type: String, default: "" },
    ipAddress: { type: String, default: "" },

    // ── Action ────────────────────────────────────────────────────────────
    action: {
      type:     String,
      required: true,
      index:    true,
      enum: [
        // ── Data Operations ──────────────────────────────────────────────
        "upload",
        "auto_fill",
        "manual_fill",
        "export",
        "module_created",
        "module_updated",
        "module_deleted",
        "record_submitted",
        "record_approved",
        "record_rejected",
        "record_draft_saved",
        "document_exported",
        "document_archived",
        "document_purged",

        // ── Knowledge Base ───────────────────────────────────────────────
        "knowledge_created",
        "knowledge_updated",
        "knowledge_deleted",

        // ── Queue & Jobs ─────────────────────────────────────────────────
        "queue_processed",
        "queue_failed",
        "queue_retry",
        "queue_cancelled",

        // ── Security Events (Phase 10) ────────────────────────────────────
        "login",
        "logout",
        "login_failed",
        "account_locked",
        "account_unlocked",
        "token_refresh",
        "token_revoked",
        "session_revoked",
        "password_change",
        "password_reset",
        "permission_denied",
        "mfa_enabled",
        "mfa_disabled",

        // ── Administration (Phase 10) ─────────────────────────────────────
        "user_created",
        "user_updated",
        "user_deleted",
        "role_changed",
        "permission_granted",
        "permission_revoked",
        "config_changed",

        // ── Backup & Recovery (Phase 10) ──────────────────────────────────
        "backup_created",
        "backup_verified",
        "backup_restored",
        "backup_deleted",
        "backup_scheduled",

        // ── System Operations ─────────────────────────────────────────────
        "system_startup",
        "system_shutdown",
        "migration_run",
        "index_validated",

        // ── Phase 4: Workflow & Lifecycle ─────────────────────────────────
        "record_workflow_transition",   // covers submit/approve/reject/resubmit/publish
        "module_lifecycle_changed",     // Active/Archived/Deprecated transitions
        "validation_failed",            // field or cross-field validation failure
        "draft_autosaved",              // autosave event (sampled — not every 30s)
      ],
    },

    // ── Content ───────────────────────────────────────────────────────────
    description: { type: String, default: "" },
    metadata:    { type: mongoose.Schema.Types.Mixed, default: {} },
    success:     { type: Boolean, default: true },
    durationMs:  { type: Number, default: 0 },

    // ── Tamper Detection ──────────────────────────────────────────────────
    // SHA-256 of (userId + action + description + metadata + previousHash)
    // previousHash links this record to the previous one forming a chain.
    hash:         { type: String, default: "" },
    previousHash: { type: String, default: "" },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // append-only
  }
);

// ── Indexes ───────────────────────────────────────────────────────────────
auditLogSchema.index({ instituteId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, success: 1, createdAt: -1 });
auditLogSchema.index({ traceId: 1 }, { sparse: true });
auditLogSchema.index({ sessionId: 1 }, { sparse: true });

// ── Chain hash generation ─────────────────────────────────────────────────
auditLogSchema.pre("save", async function () {
  if (this.hash) return; // Already hashed (e.g. in testing)

  try {
    // Get the hash of the previous record for chaining
    const AuditLog = this.constructor;
    const prev = await AuditLog.findOne({}).sort({ createdAt: -1 }).select("hash").lean();
    this.previousHash = prev?.hash || "GENESIS";

    // Hash this record's content
    const content = [
      this.userId,
      this.action,
      this.description,
      JSON.stringify(this.metadata || {}),
      this.previousHash,
    ].join("|");

    this.hash = crypto.createHash("sha256").update(content).digest("hex");
  } catch {
    // Never let hash calculation break the audit write
    this.hash = crypto.randomUUID();
  }
});

module.exports = mongoose.model("AuditLog", auditLogSchema);
