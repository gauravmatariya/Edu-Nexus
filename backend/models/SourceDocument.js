/**
 * models/SourceDocument.js — Enterprise Institutional Document Asset.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Every uploaded document is a permanent institutional asset.
 * This schema maintains complete lifecycle metadata from upload through archival.
 *
 * Upload → AI Analysis → Module Generation → Approval → Export → Archival
 *
 * BACKWARD COMPATIBLE: All new fields are optional with safe defaults.
 * Old documents without new fields continue to work via schema defaults.
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Sub-schemas ─────────────────────────────────────────────────────────────

const institutionalMetadataSchema = new mongoose.Schema({
  department:        { type: String, default: "" },
  documentCategory:  { type: String, default: "General" }, // Accreditation, Faculty, Financial, etc.
  documentClass:     { type: String, default: "Source" },  // Source, Template, Report, Archive
  accreditationCycle:{ type: String, default: "" },        // e.g., "NAAC 2025-26"
  academicYear:      { type: String, default: "" },        // e.g., "2025-26"
  owner:             { type: String, default: "" },        // User ID of responsible owner
  ownerName:         { type: String, default: "" },
  tags:              { type: [String], default: [] },
  namingStandardCompliant: { type: Boolean, default: null },  // null = not yet validated
  namingViolationReason:   { type: String, default: "" },
  externalRef:       { type: String, default: "" },        // External system reference/ID
  confidentiality:   { type: String, enum: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"], default: "INTERNAL" },
}, { _id: false });

const processingMetadataSchema = new mongoose.Schema({
  aiConfidenceScore:     { type: Number, default: null },
  parserVersion:         { type: String, default: "" },
  processingDurationMs:  { type: Number, default: 0 },
  fieldMappingAccuracy:  { type: Number, default: null }, // 0–100
  extractedSections:     { type: Number, default: 0 },
  totalFieldsDetected:   { type: Number, default: 0 },
  warningsCount:         { type: Number, default: 0 },
  errorsCount:           { type: Number, default: 0 },
  processingNotes:       { type: String, default: "" },
  pythonEngineVersion:   { type: String, default: "" },
  lastAnalyzedAt:        { type: Date, default: null },
}, { _id: false });

const storagePolicySchema = new mongoose.Schema({
  binaryRetained:        { type: Boolean, default: true },     // Keep original binary permanently
  encryptionEnabled:     { type: Boolean, default: false },
  encryptionKeyVersion:  { type: String, default: "" },
  checksumSHA256:        { type: String, default: "" },        // SHA-256 of original file at upload
  storageTier:           { type: String, enum: ["HOT", "WARM", "COLD", "ARCHIVED"], default: "HOT" },
  compressionApplied:    { type: Boolean, default: false },
}, { _id: false });

const lifecycleSchema = new mongoose.Schema({
  retentionDate:      { type: Date, default: null },       // Auto-purge/archive after this date
  scheduledArchivalAt:{ type: Date, default: null },
  archivedAt:         { type: Date, default: null },
  archivalReason:     { type: String, default: "" },
  archivalPackageId:  { type: String, default: null },     // Ref to ArchivalPackage
  purgedAt:           { type: Date, default: null },
  purgedBy:           { type: String, default: null },
  lastReviewedAt:     { type: Date, default: null },
  lastReviewedBy:     { type: String, default: null },
  nextReviewDate:     { type: Date, default: null },
  lifecycleNotes:     { type: String, default: "" },
}, { _id: false });

const relationshipsSchema = new mongoose.Schema({
  linkedModules:           { type: [String], default: [] },  // Module.moduleId[]
  linkedBundles:           { type: [String], default: [] },  // Bundle._id[]
  linkedExports:           { type: [String], default: [] },  // ExportRecord.exportId[]
  linkedKnowledgeEntries:  { type: [String], default: [] },  // ModuleKnowledge._id[]
  parentDocumentId:        { type: String, default: null },  // If derived from another document
  derivedDocuments:        { type: [String], default: [] },  // Documents derived from this one
  importedFileId:          { type: String, default: null },  // Linked ImportedFile._id
}, { _id: false });

const approvalWorkflowSchema = new mongoose.Schema({
  requiresApproval:   { type: Boolean, default: false },
  requiredApprovers:  { type: [String], default: [] },   // User IDs
  approvals:          [{
    _id: false,
    approvedBy:  { type: String },
    approvedAt:  { type: Date },
    comments:    { type: String, default: "" },
  }],
  pendingApproval:    { type: Boolean, default: false },
  approvedAt:         { type: Date, default: null },
  approvedBy:         { type: String, default: null },
  rejectedAt:         { type: Date, default: null },
  rejectedBy:         { type: String, default: null },
  rejectionReason:    { type: String, default: "" },
}, { _id: false });

const exportHistoryEntrySchema = new mongoose.Schema({
  exportId:       { type: String, required: true },
  exportedAt:     { type: Date, default: Date.now },
  exportedBy:     { type: String, required: true },
  exportStrategy: { type: String, default: "INSTITUTIONAL_REPORT" },
  outputFormat:   { type: String, default: "xlsx" },
  fileSizeBytes:  { type: Number, default: 0 },
  traceId:        { type: String, default: "" },
}, { _id: false });

// ── Main Schema ──────────────────────────────────────────────────────────────

const sourceDocumentSchema = new mongoose.Schema({
  // ── Permanent Identity ─────────────────────────────────────────────────────
  documentId:   { type: String, required: true, unique: true, index: true },
  originalName: { type: String, required: true },
  fileType:     { type: String, required: true },
  fileSize:     { type: Number, default: 0 },
  mimeType:     { type: String, default: "" },

  // ── Storage ────────────────────────────────────────────────────────────────
  // Binary retained for high-fidelity export reconstruction
  fileData:           { type: Buffer },
  // DEPRECATED: fileDataCleared (kept for backward compat) — use storagePolicy.binaryRetained
  fileDataCleared:    { type: Boolean, default: false },

  // ── Uploader / Scope ───────────────────────────────────────────────────────
  uploadedBy:         { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
  uploadedByUserId:   { type: String, index: true },
  instituteName:      { type: String, default: "", index: true },

  // ── Raw Extraction (Data Manager) ─────────────────────────────────────────
  rawData:         { type: mongoose.Schema.Types.Mixed },
  columnHeaders:   [String],
  totalRecords:    { type: Number, default: 0 },
  totalColumns:    { type: Number, default: 0 },
  fileName:        { type: String },
  detectedModules: [{ type: mongoose.Schema.Types.Mixed }],

  // ── AI Analysis ───────────────────────────────────────────────────────────
  aiAnalysisResult: { type: mongoose.Schema.Types.Mixed },

  // ── Lifecycle Status ──────────────────────────────────────────────────────
  status: {
    type: String,
    enum: [
      "UPLOADED",
      "ANALYZING",
      "ANALYZED",
      "GENERATING",
      "MODULES_GENERATED",
      "AWAITING_APPROVAL",
      "APPROVED",
      "FAILED",
      "ARCHIVED",
      "PURGED",
    ],
    default: "UPLOADED",
    index: true,
  },
  statusMessage:  { type: String, default: "" },

  // ── Archival Status (legacy, preserved for BC) ────────────────────────────
  archivalStatus: { type: String, enum: ["ACTIVE", "ARCHIVED", "PURGED"], default: "ACTIVE" },

  // ── Versioning ────────────────────────────────────────────────────────────
  currentVersion: { type: Number, default: 1 },
  revisionCount:  { type: Number, default: 0 },

  // ── Legacy linkages (kept for BC) ─────────────────────────────────────────
  linkedModules:  [{ type: String, index: true }],
  linkedBundleId: { type: String, default: null, index: true },

  // ── Enterprise Sub-documents ──────────────────────────────────────────────
  institutionalMetadata: { type: institutionalMetadataSchema, default: () => ({}) },
  processingMetadata:    { type: processingMetadataSchema,    default: () => ({}) },
  storagePolicy:         { type: storagePolicySchema,         default: () => ({}) },
  lifecycle:             { type: lifecycleSchema,             default: () => ({}) },
  relationships:         { type: relationshipsSchema,         default: () => ({}) },
  approvalWorkflow:      { type: approvalWorkflowSchema,      default: () => ({}) },
  exportHistory:         { type: [exportHistoryEntrySchema],  default: [] },

}, {
  timestamps: true,
  collection: "source_documents",
});

// ── Indexes ──────────────────────────────────────────────────────────────────

sourceDocumentSchema.index(
  { instituteName: 1, status: 1, createdAt: -1 },
  { name: "institute_history" }
);
sourceDocumentSchema.index(
  { instituteName: 1, "institutionalMetadata.documentCategory": 1 },
  { name: "institute_category" }
);
sourceDocumentSchema.index(
  { instituteName: 1, "institutionalMetadata.academicYear": 1 },
  { name: "institute_academic_year" }
);
sourceDocumentSchema.index(
  { instituteName: 1, "lifecycle.retentionDate": 1 },
  { name: "retention_schedule", sparse: true }
);
sourceDocumentSchema.index(
  { "storagePolicy.checksumSHA256": 1 },
  { name: "checksum_lookup", sparse: true }
);

// ── Instance Methods ──────────────────────────────────────────────────────────

/**
 * Compute and store SHA-256 checksum from current fileData.
 * Call before first save after upload.
 */
sourceDocumentSchema.methods.computeChecksum = function () {
  if (this.fileData && this.fileData.length > 0) {
    const hash = crypto.createHash("sha256").update(this.fileData).digest("hex");
    this.storagePolicy.checksumSHA256 = hash;
    return hash;
  }
  return null;
};

/**
 * Verify current fileData matches stored checksum.
 * Returns { valid, stored, computed }
 */
sourceDocumentSchema.methods.verifyChecksum = function () {
  const stored = this.storagePolicy?.checksumSHA256;
  if (!stored || !this.fileData) return { valid: null, stored, computed: null };
  const computed = crypto.createHash("sha256").update(this.fileData).digest("hex");
  return { valid: stored === computed, stored, computed };
};

/**
 * Record an export in exportHistory and relationships.
 */
sourceDocumentSchema.methods.recordExport = function (exportEntry) {
  this.exportHistory.push(exportEntry);
  if (!this.relationships.linkedExports.includes(exportEntry.exportId)) {
    this.relationships.linkedExports.push(exportEntry.exportId);
  }
};

module.exports = mongoose.model("SourceDocument", sourceDocumentSchema);
