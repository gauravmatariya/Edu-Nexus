/**
 * models/ImportedFile.js — Enterprise Institutional Data Asset.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Stores the COMPLETE file data as JSON (not module-wise).
 * Every imported file is now a permanent, versioned, traceable institutional asset.
 * Detected modules are metadata references into the raw data.
 *
 * BACKWARD COMPATIBLE: All new fields are optional with safe defaults.
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");
const { v4: uuidv4 } = (() => {
  try { return require("uuid"); }
  catch { return { v4: () => crypto.randomUUID() }; }
})();

// ── Sub-schemas ──────────────────────────────────────────────────────────────

const detectedModuleSchema = new mongoose.Schema(
  {
    name:     { type: String, required: true },
    icon:     { type: String, default: "📁" },
    columns:  [String],
    rowCount: { type: Number, default: 0 },
  },
  { _id: false }
);

const importedFileLifecycleSchema = new mongoose.Schema({
  retentionDate:       { type: Date, default: null },
  scheduledArchivalAt: { type: Date, default: null },
  archivedAt:          { type: Date, default: null },
  archivalReason:      { type: String, default: "" },
  archivalPackageId:   { type: String, default: null },
  purgedAt:            { type: Date, default: null },
  purgedBy:            { type: String, default: null },
}, { _id: false });

const importedFileMetadataSchema = new mongoose.Schema({
  department:         { type: String, default: "" },
  documentCategory:   { type: String, default: "Data" },
  academicYear:       { type: String, default: "" },
  accreditationCycle: { type: String, default: "" },
  owner:              { type: String, default: "" },
  tags:               { type: [String], default: [] },
  confidentiality:    {
    type: String,
    enum: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"],
    default: "INTERNAL",
  },
}, { _id: false });

// ── Main Schema ──────────────────────────────────────────────────────────────

const importedFileSchema = new mongoose.Schema(
  {
    // ── Permanent Identity ───────────────────────────────────────────────────
    // documentId — permanent UUID that never changes (aligned with SourceDocument pattern)
    documentId:      { type: String, default: () => crypto.randomUUID(), unique: true, index: true },

    // ── Core Fields (unchanged for BC) ───────────────────────────────────────
    fileName:         { type: String, required: true },
    originalName:     { type: String, required: true },
    fileType:         { type: String, required: true, enum: ["xlsx", "csv", "json", "xls", "tsv"] },
    uploadedBy:       { type: String, required: true },
    uploadedByUserId: { type: String, required: true, index: true },
    uploadedAt:       { type: Date, default: Date.now },
    totalRecords:     { type: Number, default: 0 },
    totalColumns:     { type: Number, default: 0 },
    detectedModules:  [detectedModuleSchema],
    columnHeaders:    [String],
    rawData:          { type: mongoose.Schema.Types.Mixed, required: true },
    fileSize:         { type: Number, default: 0 },
    instituteName:    { type: String, default: "", index: true },

    // ── Versioning ────────────────────────────────────────────────────────────
    currentVersion: { type: Number, default: 1 },
    revisionCount:  { type: Number, default: 0 },

    // ── Archival Status ───────────────────────────────────────────────────────
    archivalStatus: {
      type: String,
      enum: ["ACTIVE", "ARCHIVED", "PURGED"],
      default: "ACTIVE",
      index: true,
    },

    // ── Integrity ─────────────────────────────────────────────────────────────
    checksumSHA256: { type: String, default: "" },

    // ── Linked Source Document (if uploaded via AI Manager) ───────────────────
    sourceDocumentId: { type: String, default: null, index: true },

    // ── Enterprise Sub-documents ──────────────────────────────────────────────
    institutionalMetadata: { type: importedFileMetadataSchema,    default: () => ({}) },
    lifecycle:             { type: importedFileLifecycleSchema,   default: () => ({}) },
  },
  {
    timestamps: true,
    collection: "imported_files",
  }
);

// ── Indexes ───────────────────────────────────────────────────────────────────

importedFileSchema.index({ uploadedBy: 1, uploadedAt: -1 });
importedFileSchema.index({ uploadedByUserId: 1, uploadedAt: -1 });
importedFileSchema.index({ instituteName: 1, uploadedAt: -1 });
importedFileSchema.index({ uploadedAt: -1 });
importedFileSchema.index({ instituteName: 1, archivalStatus: 1 });
importedFileSchema.index(
  { instituteName: 1, "lifecycle.retentionDate": 1 },
  { sparse: true, name: "imported_retention" }
);

// ── Instance Methods ──────────────────────────────────────────────────────────

/**
 * Compute SHA-256 checksum from rawData JSON string.
 * Stored at upload time for future tamper detection.
 */
importedFileSchema.methods.computeChecksum = function () {
  try {
    const content = JSON.stringify(this.rawData || {});
    const hash = crypto.createHash("sha256").update(content).digest("hex");
    this.checksumSHA256 = hash;
    return hash;
  } catch {
    return null;
  }
};

/**
 * Verify rawData integrity against stored checksum.
 */
importedFileSchema.methods.verifyChecksum = function () {
  const stored = this.checksumSHA256;
  if (!stored) return { valid: null, stored: null, computed: null };
  try {
    const computed = crypto.createHash("sha256")
      .update(JSON.stringify(this.rawData || {}))
      .digest("hex");
    return { valid: stored === computed, stored, computed };
  } catch {
    return { valid: false, stored, computed: null };
  }
};

module.exports = mongoose.model("ImportedFile", importedFileSchema);
