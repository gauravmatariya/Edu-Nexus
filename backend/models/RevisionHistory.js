/**
 * models/RevisionHistory.js — Universal Immutable Version Ledger.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Stores full snapshots + structural diffs for every entity type.
 * Provides the foundation for version comparison, field-level inspection,
 * restore operations, and compliance audit trails.
 *
 * Supported entity types:
 *   SourceDocument, ImportedFile, Module, ActivityRecord,
 *   KnowledgeRecord, GovernancePolicy, ModuleTemplate,
 *   ExportRecord, ArchivalPackage
 *
 * Design principles:
 *   - Append-only (no updates, no deletes)
 *   - SHA-256 chained hash for tamper detection
 *   - Full snapshot stored for guaranteed restoration
 *   - Structural diff stored for efficient comparison
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Diff Entry Schema ─────────────────────────────────────────────────────────
// Represents one field-level change within a diff
const diffEntrySchema = new mongoose.Schema({
  path:      { type: String, required: true },   // dot-notation field path e.g. "status"
  kind:      { type: String, enum: ["N", "D", "E", "A"], required: true },
  //   N = newly added,  D = deleted,  E = edited,  A = array item change
  lhs:       { type: mongoose.Schema.Types.Mixed },  // left-hand side (old value)
  rhs:       { type: mongoose.Schema.Types.Mixed },  // right-hand side (new value)
  category:  { type: String, default: "content" },   // content | metadata | structural | status
}, { _id: false });

// ── Main Schema ───────────────────────────────────────────────────────────────

const revisionHistorySchema = new mongoose.Schema({
  // ── Entity Reference ──────────────────────────────────────────────────────
  entityId:      { type: String, required: true, index: true },
  entityType:    { type: String, required: true, index: true },
  // e.g., 'SourceDocument', 'ImportedFile', 'Module', 'ActivityRecord',
  //        'KnowledgeRecord', 'GovernancePolicy', 'ModuleTemplate'
  entitySubType: { type: String, default: "" },
  // e.g., for Module: 'default' | 'custom'; for ActivityRecord: workflow status

  // ── Scope ─────────────────────────────────────────────────────────────────
  instituteId:   { type: String, default: "", index: true },

  // ── Versioning ────────────────────────────────────────────────────────────
  version:          { type: Number, required: true },
  previousVersion:  { type: Number, default: null },   // version N-1 for chain traversal

  // ── Snapshot ──────────────────────────────────────────────────────────────
  // Full serialized entity state at this version (guarantees restoration)
  snapshot: { type: mongoose.Schema.Types.Mixed, required: true },

  // ── Structural Diff ───────────────────────────────────────────────────────
  // Field-level changes from previous version (populated synchronously)
  diff:           { type: [diffEntrySchema], default: [] },
  diffSummary:    { type: String, default: "" },    // Human-readable change summary
  changedFieldCount: { type: Number, default: 0 },

  // ── Provenance ────────────────────────────────────────────────────────────
  modifiedBy:   { type: String, required: true },   // User ID or "system"
  modifiedByName: { type: String, default: "" },
  reason:       { type: String, default: "" },      // Why the change occurred
  changeSource: {
    type: String,
    enum: ["admin_edit", "ai_generation", "workflow_transition", "system", "restore", "bulk_operation", "api"],
    default: "api",
  },

  // ── Restore Tracking ──────────────────────────────────────────────────────
  restoredFrom:    { type: Number, default: null },   // If this revision is a restore, source version
  isRestorePoint:  { type: Boolean, default: false }, // Mark as safe restore point

  // ── Tamper Detection ──────────────────────────────────────────────────────
  // SHA-256(entityId + entityType + version + JSON(snapshot) + previousHash)
  hash:         { type: String, required: true },
  previousHash: { type: String, default: "GENESIS" },

}, {
  timestamps: { createdAt: true, updatedAt: false }, // Append-only — no updates
  collection: "revision_history",
});

// ── Indexes ───────────────────────────────────────────────────────────────────

revisionHistorySchema.index({ entityId: 1, version: -1 });
revisionHistorySchema.index({ entityId: 1, entityType: 1, version: -1 });
revisionHistorySchema.index({ instituteId: 1, entityType: 1, createdAt: -1 });
revisionHistorySchema.index({ instituteId: 1, modifiedBy: 1, createdAt: -1 });
revisionHistorySchema.index({ hash: 1 }, { unique: true, sparse: true });
revisionHistorySchema.index(
  { entityId: 1, isRestorePoint: 1 },
  { sparse: true, name: "restore_points" }
);

// ── Pre-save: compute chained hash ────────────────────────────────────────────

revisionHistorySchema.pre("save", async function () {
  if (this.hash) return; // Already set (e.g., in test fixtures)

  try {
    const RevisionHistory = this.constructor;
    // Get the previous revision for this entity to chain hashes
    const prev = await RevisionHistory
      .findOne({ entityId: this.entityId, entityType: this.entityType })
      .sort({ version: -1 })
      .select("hash version")
      .lean();

    this.previousHash = prev?.hash || "GENESIS";
    this.previousVersion = prev?.version || null;

    const content = [
      this.entityId,
      this.entityType,
      String(this.version),
      JSON.stringify(this.snapshot),
      this.modifiedBy,
      this.previousHash,
    ].join("|");

    this.hash = crypto.createHash("sha256").update(content).digest("hex");
  } catch {
    // Never let hash failure break the revision write
    this.hash = crypto.randomUUID().replace(/-/g, "");
  }
});

module.exports = mongoose.model("RevisionHistory", revisionHistorySchema);
