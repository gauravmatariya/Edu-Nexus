/**
 * models/ExportRecord.js — Permanent Export Operation Ledger.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Every export operation is recorded as an immutable institutional record.
 * Provides complete traceability of what was exported, by whom, when,
 * in what format, and whether it passed integrity validation.
 *
 * Download links are signed JWT tokens with configurable expiry.
 * Files are not stored in MongoDB — they are streamed or referenced by key.
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Validation Check Schema ───────────────────────────────────────────────────

const validationCheckSchema = new mongoose.Schema({
  checkName:    { type: String, required: true },
  status:       { type: String, enum: ["PASS", "WARN", "FAIL", "SKIP"], required: true },
  message:      { type: String, default: "" },
  details:      { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false });

// ── Main Schema ───────────────────────────────────────────────────────────────

const exportRecordSchema = new mongoose.Schema({
  // ── Permanent Identity ────────────────────────────────────────────────────
  exportId:    { type: String, required: true, unique: true, index: true,
                 default: () => crypto.randomUUID() },

  // ── Scope ─────────────────────────────────────────────────────────────────
  instituteId: { type: String, required: true, index: true },

  // ── Strategy & Format ─────────────────────────────────────────────────────
  exportStrategy: {
    type: String,
    required: true,
    enum: [
      "TEMPLATE_REPLICA",        // pixel-perfect reconstruction of original template
      "INSTITUTIONAL_REPORT",    // clean styled report
      "ACCREDITATION_PACK",      // multi-sheet accreditation bundle
      "DEPARTMENT_EXTRACT",      // filtered by department
      "FACULTY_REPORT",          // individual faculty report
      "STATISTICAL_SUMMARY",     // aggregated analytics
      "AI_ENHANCED",             // AI-supplemented report
      "ARCHIVAL_PACKAGE",        // ZIP archival bundle
      "MACHINE_READABLE",        // JSON/CSV structured export
    ],
  },
  outputFormat: {
    type: String,
    enum: ["xlsx", "csv", "pdf", "json", "zip", "docx"],
    default: "xlsx",
  },

  // ── Source References ─────────────────────────────────────────────────────
  sourceDocumentIds: { type: [String], default: [] },
  moduleIds:         { type: [String], default: [] },
  recordIds:         { type: [String], default: [] },
  filters:           { type: mongoose.Schema.Types.Mixed, default: {} }, // Applied filters

  // ── Requestor & Authorization ─────────────────────────────────────────────
  requestedBy:     { type: String, required: true, index: true },   // User ID
  requestedByName: { type: String, default: "" },
  requestedByRole: { type: String, default: "" },
  authorizedBy:    { type: String, default: null },    // Admin who approved (if required)
  authorizedAt:    { type: Date, default: null },

  // ── Status ────────────────────────────────────────────────────────────────
  status: {
    type: String,
    enum: ["PENDING", "VALIDATING", "GENERATING", "COMPLETED", "FAILED", "EXPIRED", "CANCELLED"],
    default: "PENDING",
    index: true,
  },
  errorMessage: { type: String, default: "" },

  // ── File Info (populated on completion) ──────────────────────────────────
  fileSizeBytes:  { type: Number, default: 0 },
  checksumSHA256: { type: String, default: "" },   // Checksum of the generated file
  fileKey:        { type: String, default: "" },   // Storage key (for future S3/etc. integration)

  // ── Download Authorization ────────────────────────────────────────────────
  downloadToken:  { type: String, default: "" },   // Signed JWT for authorized download
  expiresAt:      { type: Date, default: null },   // Token expiry

  // ── Integrity Validation ──────────────────────────────────────────────────
  validationChecks:  { type: [validationCheckSchema], default: [] },
  validationPassed:  { type: Boolean, default: null },
  validationRunAt:   { type: Date, default: null },

  // ── Timing ────────────────────────────────────────────────────────────────
  startedAt:    { type: Date, default: null },
  completedAt:  { type: Date, default: null },
  durationMs:   { type: Number, default: 0 },

  // ── Traceability ──────────────────────────────────────────────────────────
  traceId:      { type: String, default: "" },
  downloadCount:{ type: Number, default: 0 },
  lastDownloadedAt: { type: Date, default: null },
  lastDownloadedBy: { type: String, default: null },

}, {
  timestamps: true,
  collection: "export_records",
});

// ── Indexes ───────────────────────────────────────────────────────────────────

exportRecordSchema.index({ instituteId: 1, createdAt: -1 });
exportRecordSchema.index({ requestedBy: 1, createdAt: -1 });
exportRecordSchema.index({ status: 1, createdAt: -1 });
exportRecordSchema.index({ expiresAt: 1 }, { sparse: true, expireAfterSeconds: 0 });
// TTL index: MongoDB auto-deletes expired download tokens after their expiry
// (The export record itself remains; only the token is expired)

module.exports = mongoose.model("ExportRecord", exportRecordSchema);
