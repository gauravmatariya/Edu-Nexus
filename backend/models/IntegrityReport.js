/**
 * models/IntegrityReport.js — Data Integrity Verification Record.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Every import and export operation runs through an integrity verification
 * suite. Results are stored permanently as IntegrityReports for:
 *   - Compliance evidence (accreditation inspections)
 *   - Historical trend analysis (are integrity failures increasing?)
 *   - Regulatory audit trails (what was verified, when, and by whom)
 *
 * Reports are generated for:
 *   - Document import (upload → parse → analyze pipeline)
 *   - Export generation (pre-export validation)
 *   - On-demand document verification
 *   - Scheduled batch sweeps
 */
const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Individual Check Schema ───────────────────────────────────────────────────

const integrityCheckSchema = new mongoose.Schema({
  checkId:     { type: String, required: true },
  checkName:   { type: String, required: true },
  category:    {
    type: String,
    enum: ["structural", "field_mapping", "relationship", "formatting",
           "calculation", "checksum", "metadata", "access", "custom"],
    required: true,
  },
  status:      { type: String, enum: ["PASS", "WARN", "FAIL", "SKIP"], required: true },
  severity:    { type: String, enum: ["info", "warning", "error", "critical"], default: "info" },
  message:     { type: String, default: "" },
  details:     { type: mongoose.Schema.Types.Mixed, default: null },
  durationMs:  { type: Number, default: 0 },
  autoFixed:   { type: Boolean, default: false },    // Did the system auto-correct this issue?
  fixApplied:  { type: String, default: "" },        // Description of auto-fix if applied
}, { _id: false });

// ── Main Schema ───────────────────────────────────────────────────────────────

const integrityReportSchema = new mongoose.Schema({
  // ── Permanent Identity ────────────────────────────────────────────────────
  reportId:    { type: String, required: true, unique: true, index: true,
                 default: () => crypto.randomUUID() },

  // ── Scope ─────────────────────────────────────────────────────────────────
  instituteId: { type: String, required: true, index: true },

  // ── Target Entity ─────────────────────────────────────────────────────────
  entityId:    { type: String, required: true, index: true },
  entityType:  {
    type: String,
    required: true,
    enum: ["SourceDocument", "ImportedFile", "Module", "ActivityRecord",
           "ExportRecord", "ArchivalPackage", "batch"],
  },

  // ── Verification Context ──────────────────────────────────────────────────
  verificationType: {
    type: String,
    required: true,
    enum: ["import", "export", "on_demand", "scheduled_sweep", "pre_archival"],
  },
  linkedExportId:      { type: String, default: null },  // If verification was for an export
  linkedArchivalId:    { type: String, default: null },  // If verification was pre-archival

  // ── Results ───────────────────────────────────────────────────────────────
  checks:       { type: [integrityCheckSchema], default: [] },
  totalChecks:  { type: Number, default: 0 },
  passedChecks: { type: Number, default: 0 },
  warnChecks:   { type: Number, default: 0 },
  failedChecks: { type: Number, default: 0 },
  skippedChecks:{ type: Number, default: 0 },

  overallStatus: {
    type: String,
    enum: ["PASS", "WARN", "FAIL"],
    required: true,
    index: true,
  },
  overallMessage: { type: String, default: "" },

  // ── Actor ────────────────────────────────────────────────────────────────
  runBy:     { type: String, required: true },   // User ID or "system"
  runByName: { type: String, default: "" },

  // ── Timing ────────────────────────────────────────────────────────────────
  runAt:       { type: Date, default: Date.now },
  durationMs:  { type: Number, default: 0 },

  // ── Action Required ───────────────────────────────────────────────────────
  actionRequired:     { type: Boolean, default: false },
  recommendedActions: { type: [String], default: [] },
  resolvedAt:         { type: Date, default: null },
  resolvedBy:         { type: String, default: null },
  resolutionNotes:    { type: String, default: "" },

  // ── Traceability ─────────────────────────────────────────────────────────
  traceId:     { type: String, default: "" },

}, {
  timestamps: { createdAt: true, updatedAt: false }, // Append-only
  collection: "integrity_reports",
});

// ── Indexes ───────────────────────────────────────────────────────────────────

integrityReportSchema.index({ instituteId: 1, runAt: -1 });
integrityReportSchema.index({ entityId: 1, runAt: -1 });
integrityReportSchema.index({ instituteId: 1, overallStatus: 1, runAt: -1 });
integrityReportSchema.index({ overallStatus: 1, actionRequired: 1, runAt: -1 });

module.exports = mongoose.model("IntegrityReport", integrityReportSchema);
