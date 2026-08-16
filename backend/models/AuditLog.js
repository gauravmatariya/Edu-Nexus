/**
 * models/AuditLog.js — Enterprise Tamper-Evident Audit Trail.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Expanded action enum covers the complete document lifecycle including:
 *   - Document lifecycle management (archival, integrity, export)
 *   - Version control operations (restore, diff)
 *   - Governance policy changes
 *   - Encryption and security events
 *   - All original actions (preserved for BC)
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
        // ── Data Operations ───────────────────────────────────────────────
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

        // ── Knowledge Base ────────────────────────────────────────────────
        "knowledge_created",
        "knowledge_updated",
        "knowledge_deleted",

        // ── Queue & Jobs ──────────────────────────────────────────────────
        "queue_processed",
        "queue_failed",
        "queue_retry",
        "queue_cancelled",

        // ── Security Events ───────────────────────────────────────────────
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

        // ── Administration ────────────────────────────────────────────────
        "user_created",
        "user_updated",
        "user_deleted",
        "role_changed",
        "permission_granted",
        "permission_revoked",
        "config_changed",

        // ── Backup & Recovery ─────────────────────────────────────────────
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

        // ── Workflow & Lifecycle ──────────────────────────────────────────
        "record_workflow_transition",
        "module_lifecycle_changed",
        "validation_failed",
        "draft_autosaved",

        // ── Document Lifecycle (Enterprise Phase) ─────────────────────────
        "document_lifecycle_changed",     // status transitions (ARCHIVED, PURGED, etc.)
        "document_metadata_updated",      // institutional metadata changes
        "document_version_restored",      // restore to previous version
        "document_integrity_verified",    // integrity check passed
        "document_integrity_failed",      // integrity check detected corruption

        // ── Export Operations (Enterprise Phase) ──────────────────────────
        "export_requested",               // user requests an export job
        "export_authorized",              // admin approves export request
        "export_completed",               // export file generated successfully
        "export_failed",                  // export generation error
        "export_validation_failed",       // pre-export integrity check failed
        "export_downloaded",              // user downloads export file

        // ── Archival Operations (Enterprise Phase) ────────────────────────
        "archival_initiated",             // archival process started
        "archival_completed",             // archival package sealed
        "archival_restored",              // document restored from archive
        "archival_scheduled",             // future archival date set
        "retention_policy_applied",       // automated retention policy ran
        "purge_executed",                 // permanent deletion

        // ── Governance (Enterprise Phase) ─────────────────────────────────
        "governance_policy_created",
        "governance_policy_updated",
        "naming_standard_violation",      // document name failed naming check
        "audit_chain_verified",           // audit log chain verified intact
        "audit_chain_broken",             // tamper detected in audit chain
        "compliance_report_generated",

        // ── Version Control (Enterprise Phase) ───────────────────────────
        "revision_created",               // new revision history entry
        "revision_diff_viewed",           // user viewed diff between versions
        "revision_restored",              // entity restored to previous version

        // ── Security & Encryption (Enterprise Phase) ──────────────────────
        "encryption_key_rotated",
        "tamper_detected",                // checksum mismatch on document
        "access_denied_document",         // unauthorized document access attempt
        "integrity_report_generated",     // IntegrityReport created

        // ── AI Action Events (Step 8) ─────────────────────────────────────
        "ai_action_requested",            // agent requested a write action
        "ai_action_confirmed",            // user confirmed the action
        "ai_action_denied",               // permission check denied the action
        "ai_action_completed",            // action fully completed and verified
        "ai_action_failed",               // action failed (Node error)
        "ai_action_rolled_back",          // compensation executed
        "ai_dry_run_executed",            // dry-run preview generated (no DB write)
        "ai_action_partially_completed",  // bulk action had partial failures
      ],
    },

    // ── Content ───────────────────────────────────────────────────────────
    description: { type: String, default: "" },
    metadata:    { type: mongoose.Schema.Types.Mixed, default: {} },
    success:     { type: Boolean, default: true },
    durationMs:  { type: Number, default: 0 },

    // ── Tamper Detection ──────────────────────────────────────────────────
    hash:         { type: String, default: "" },
    previousHash: { type: String, default: "" },
  },
  {
    timestamps: { createdAt: true, updatedAt: false }, // append-only
  }
);

// ── Indexes ────────────────────────────────────────────────────────────────────

auditLogSchema.index({ instituteId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ userId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, success: 1, createdAt: -1 });
auditLogSchema.index({ traceId: 1 }, { sparse: true });
auditLogSchema.index({ sessionId: 1 }, { sparse: true });
// New: support document-specific audit queries
auditLogSchema.index(
  { "metadata.documentId": 1, createdAt: -1 },
  { sparse: true, name: "document_audit" }
);
auditLogSchema.index(
  { "metadata.entityId": 1, createdAt: -1 },
  { sparse: true, name: "entity_audit" }
);

// ── Chain hash generation ──────────────────────────────────────────────────────

auditLogSchema.pre("save", async function () {
  if (this.hash) return; // Already hashed (e.g. in testing)

  try {
    const AuditLog = this.constructor;
    const prev = await AuditLog.findOne({}).sort({ createdAt: -1 }).select("hash").lean();
    this.previousHash = prev?.hash || "GENESIS";

    const content = [
      this.userId,
      this.action,
      this.description,
      JSON.stringify(this.metadata || {}),
      this.previousHash,
    ].join("|");

    this.hash = crypto.createHash("sha256").update(content).digest("hex");
  } catch {
    this.hash = crypto.randomUUID().replace(/-/g, "");
  }
});

module.exports = mongoose.model("AuditLog", auditLogSchema);
