/**
 * models/ArchivalPackage.js — Sealed Institutional Archival Unit.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * An ArchivalPackage is a self-contained, sealed record created when any
 * institutional entity transitions to ARCHIVED or PURGED state.
 *
 * It preserves:
 *   - A complete JSON manifest of the entity at archival time
 *   - All related metadata (linked modules, exports, audit events)
 *   - The original binary data (if any)
 *   - An integrity checksum for tamper detection
 *
 * Archived packages remain permanently queryable and can be unsealed
 * to restore the entity to active state (where policy permits).
 *
 * Pre-purge: a final ArchivalPackage is always created before any
 * permanent deletion. This ensures purges remain auditable.
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");

const manifestEntrySchema = new mongoose.Schema({
  key:         { type: String, required: true },
  description: { type: String, default: "" },
  sizeBytes:   { type: Number, default: 0 },
  checksum:    { type: String, default: "" },
  contentType: { type: String, default: "application/json" },
}, { _id: false });

const archivalPackageSchema = new mongoose.Schema({
  // ── Permanent Identity ────────────────────────────────────────────────────
  packageId:   { type: String, required: true, unique: true, index: true,
                 default: () => crypto.randomUUID() },

  // ── Scope ─────────────────────────────────────────────────────────────────
  instituteId: { type: String, required: true, index: true },

  // ── Archived Entity ───────────────────────────────────────────────────────
  entityType:  {
    type: String,
    required: true,
    enum: ["SourceDocument", "ImportedFile", "Module", "ActivityRecord",
           "KnowledgeRecord", "ModuleTemplate", "ExportRecord"],
  },
  entityId:      { type: String, required: true, index: true },
  entityVersion: { type: Number, required: true },  // Version at time of archival

  // ── Archival Context ──────────────────────────────────────────────────────
  archivalReason:    { type: String, default: "" },
  archivalType:      { type: String, enum: ["SCHEDULED", "MANUAL", "PRE_PURGE", "POLICY"], default: "MANUAL" },
  governancePolicyId:{ type: String, default: null },  // Policy that triggered archival

  // ── Package Status ────────────────────────────────────────────────────────
  status: {
    type: String,
    enum: ["SEALING", "SEALED", "UNSEALING", "UNSEALED", "CORRUPTED"],
    default: "SEALING",
    index: true,
  },

  // ── Manifest ─────────────────────────────────────────────────────────────
  // Lists all included data components
  manifest: { type: [manifestEntrySchema], default: [] },

  // ── Serialized Data ───────────────────────────────────────────────────────
  // Full JSON snapshot of the entity at archival time
  entitySnapshot: { type: mongoose.Schema.Types.Mixed, required: true },

  // Linked revisions (revision IDs captured at archival)
  capturedRevisionIds: { type: [String], default: [] },

  // Linked audit log IDs relevant to this entity
  capturedAuditLogIds: { type: [String], default: [] },

  // Binary data (for documents with file content) — stored if size < 16MB
  binaryData:       { type: Buffer, default: null },
  binaryMimeType:   { type: String, default: "" },
  binarySizeBytes:  { type: Number, default: 0 },
  binaryStored:     { type: Boolean, default: false },

  // ── Integrity ────────────────────────────────────────────────────────────
  checksumSHA256:   { type: String, required: true },
  sealedAt:         { type: Date, default: null },
  unsealedAt:       { type: Date, default: null },

  // ── Actor ────────────────────────────────────────────────────────────────
  createdBy:     { type: String, required: true },
  createdByName: { type: String, default: "" },
  unsealedBy:    { type: String, default: null },

  // ── Retention ────────────────────────────────────────────────────────────
  // When should this package itself be purged?
  packageRetentionDate: { type: Date, default: null },

}, {
  timestamps: true,
  collection: "archival_packages",
});

// ── Indexes ───────────────────────────────────────────────────────────────────

archivalPackageSchema.index({ instituteId: 1, entityType: 1, createdAt: -1 });
archivalPackageSchema.index({ entityId: 1, entityType: 1 });
archivalPackageSchema.index({ status: 1, createdAt: -1 });
archivalPackageSchema.index(
  { packageRetentionDate: 1 },
  { sparse: true, name: "package_retention" }
);

// ── Instance Methods ──────────────────────────────────────────────────────────

/**
 * Compute and verify package integrity.
 * Hash covers: entityId + entityType + entityVersion + entitySnapshot
 */
archivalPackageSchema.methods.computeChecksum = function () {
  const content = [
    this.entityId,
    this.entityType,
    String(this.entityVersion),
    JSON.stringify(this.entitySnapshot || {}),
  ].join("|");
  return crypto.createHash("sha256").update(content).digest("hex");
};

archivalPackageSchema.methods.verifyIntegrity = function () {
  const computed = this.computeChecksum();
  return {
    valid: computed === this.checksumSHA256,
    stored: this.checksumSHA256,
    computed,
  };
};

module.exports = mongoose.model("ArchivalPackage", archivalPackageSchema);
