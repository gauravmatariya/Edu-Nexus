/**
 * models/GovernancePolicy.js — Enterprise Institutional Governance Configuration.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Defines the full governance ruleset for each document category within an institute.
 * Policies are configurable without software modifications — administrators
 * define behavior through this schema.
 *
 * Governs: retention, archival, naming standards, approval gates,
 * export permissions, validation strictness, lifecycle transitions,
 * and accreditation mapping.
 *
 * One policy per (instituteId × documentCategory) — enforced by unique index.
 * BACKWARD COMPATIBLE: All new fields have safe defaults.
 */
const mongoose = require("mongoose");

// ── Sub-schemas ───────────────────────────────────────────────────────────────

const namingStandardSchema = new mongoose.Schema({
  pattern:          { type: String, default: "" },         // Regex pattern
  patternHint:      { type: String, default: "" },         // Human-readable description
  enforcementMode:  { type: String, enum: ["OFF", "WARN", "ENFORCE"], default: "OFF" },
  exampleCompliant: { type: String, default: "" },         // Example of compliant name
}, { _id: false });

const retentionScheduleSchema = new mongoose.Schema({
  hotDays:      { type: Number, default: 365 },    // Days in ACTIVE/HOT storage
  warmDays:     { type: Number, default: 730 },    // Days in WARM storage after hot
  archivalDays: { type: Number, default: 1825 },   // Days in ARCHIVED state (default 5 years)
  purgeDays:    { type: Number, default: 3650 },   // Days until permanent purge (default 10 years)
  archivalAction: { type: String, enum: ["ARCHIVE", "PURGE"], default: "ARCHIVE" },
  autoArchive:    { type: Boolean, default: false },  // Run automated archival when retention expires
  requireHumanApprovalForPurge: { type: Boolean, default: true },
}, { _id: false });

const exportPermissionEntrySchema = new mongoose.Schema({
  role:               { type: String, required: true },
  allowedStrategies:  { type: [String], default: ["INSTITUTIONAL_REPORT"] },
  // Strategies: TEMPLATE_REPLICA | INSTITUTIONAL_REPORT | ACCREDITATION_PACK |
  //             DEPARTMENT_EXTRACT | STATISTICAL_SUMMARY | AI_ENHANCED |
  //             ARCHIVAL_PACKAGE | MACHINE_READABLE
  requiresApproval:   { type: Boolean, default: false },
  maxExportsPerDay:   { type: Number, default: 100 },
}, { _id: false });

const lifecycleGateSchema = new mongoose.Schema({
  requireApprovalBeforeArchival: { type: Boolean, default: false },
  requireValidationBeforeExport: { type: Boolean, default: true },
  requireApprovalBeforePublish:  { type: Boolean, default: false },
  allowSelfApproval:             { type: Boolean, default: false },
  minApproversCount:             { type: Number, default: 1 },
}, { _id: false });

const validationProfileSchema = new mongoose.Schema({
  strictnessLevel:    { type: String, enum: ["LENIENT", "STANDARD", "STRICT"], default: "STANDARD" },
  requiredFieldKeys:  { type: [String], default: [] },  // standardKey[] that must be present
  crossFieldRules:    { type: [mongoose.Schema.Types.Mixed], default: [] },
  blockOnError:       { type: Boolean, default: true },
  warnOnMissingOptional: { type: Boolean, default: true },
}, { _id: false });

const accreditationMappingSchema = new mongoose.Schema({
  accreditationBody:  { type: String, default: "" },   // e.g., "NAAC", "NBA"
  cycleYear:          { type: String, default: "" },   // e.g., "2025-26"
  criterion:          { type: String, default: "" },   // e.g., "Criterion 3 - Research"
  subCriterion:       { type: String, default: "" },
  evidenceCategory:   { type: String, default: "" },
}, { _id: false });

const departmentalOwnershipSchema = new mongoose.Schema({
  department: { type: String, required: true },
  ownerRole:  { type: String, default: "institute_admin" },
  ownerUserId:{ type: String, default: "" },
  canEdit:    { type: Boolean, default: true },
  canExport:  { type: Boolean, default: true },
  canArchive: { type: Boolean, default: false },
}, { _id: false });

// ── Main Schema ───────────────────────────────────────────────────────────────

const governancePolicySchema = new mongoose.Schema({
  // ── Scope ─────────────────────────────────────────────────────────────────
  instituteId:       { type: String, required: true, index: true },
  documentCategory:  { type: String, required: true, default: "General" },
  policyName:        { type: String, default: "" },
  policyDescription: { type: String, default: "" },
  isActive:          { type: Boolean, default: true },

  // ── Legacy fields (kept for BC) ───────────────────────────────────────────
  retentionDays:     { type: Number, default: 1825 },
  archivalAction:    { type: String, enum: ["ARCHIVE", "PURGE"], default: "ARCHIVE" },
  requiresApproval:  { type: Boolean, default: true },
  exportPermissions: { type: [String], default: ["admin", "institute_admin"] },
  strictValidation:  { type: Boolean, default: true },
  lastUpdatedBy:     { type: String, required: true },

  // ── Enterprise Configuration ──────────────────────────────────────────────
  namingStandard:         { type: namingStandardSchema,         default: () => ({}) },
  retentionSchedule:      { type: retentionScheduleSchema,      default: () => ({}) },
  exportPermissionMatrix: { type: [exportPermissionEntrySchema], default: [] },
  lifecycleGates:         { type: lifecycleGateSchema,          default: () => ({}) },
  validationProfile:      { type: validationProfileSchema,      default: () => ({}) },
  accreditationMapping:   { type: accreditationMappingSchema,   default: () => ({}) },
  departmentalOwnership:  { type: [departmentalOwnershipSchema], default: [] },

  // ── Audit ─────────────────────────────────────────────────────────────────
  version:           { type: Number, default: 1 },
  lastReviewedAt:    { type: Date, default: null },
  nextReviewDate:    { type: Date, default: null },

}, {
  timestamps: true,
  collection: "governance_policies",
});

// ── Indexes ───────────────────────────────────────────────────────────────────

// One policy per category per institute
governancePolicySchema.index(
  { instituteId: 1, documentCategory: 1 },
  { unique: true }
);
governancePolicySchema.index({ instituteId: 1, isActive: 1 });

// ── Instance Methods ──────────────────────────────────────────────────────────

/**
 * Check if a document name complies with this policy's naming standard.
 * @param {string} name
 * @returns {{ compliant: boolean, reason: string }}
 */
governancePolicySchema.methods.validateName = function (name) {
  const ns = this.namingStandard;
  if (!ns || !ns.pattern || ns.enforcementMode === "OFF") {
    return { compliant: true, reason: "" };
  }
  try {
    const re = new RegExp(ns.pattern);
    if (re.test(name)) return { compliant: true, reason: "" };
    return {
      compliant: false,
      reason: ns.patternHint || `Name must match pattern: ${ns.pattern}`,
    };
  } catch {
    return { compliant: true, reason: "Pattern error — validation skipped" };
  }
};

/**
 * Check if a role has permission for a given export strategy.
 * @param {string} role
 * @param {string} strategy
 * @returns {boolean}
 */
governancePolicySchema.methods.canExport = function (role, strategy) {
  // Legacy check
  if (this.exportPermissions?.includes(role)) return true;

  // Matrix check
  const entry = (this.exportPermissionMatrix || []).find(e => e.role === role);
  if (!entry) return false;
  return entry.allowedStrategies?.includes(strategy) || false;
};

module.exports = mongoose.model("GovernancePolicy", governancePolicySchema);
