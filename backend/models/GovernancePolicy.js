/**
 * models/GovernancePolicy.js — Configurable Institutional Governance Rules
 *
 * Defines retention policies, archival rules, approval requirements,
 * and export permissions for documents based on their category.
 */
const mongoose = require("mongoose");

const governancePolicySchema = new mongoose.Schema({
  instituteId: { type: String, required: true, index: true },
  
  // E.g., 'Faculty', 'Student', 'Financial', 'Accreditation'
  documentCategory: { type: String, required: true, default: "General" },
  
  // Retention & Archival
  retentionDays: { type: Number, default: 1825 }, // Default 5 years
  archivalAction: { type: String, enum: ["ARCHIVE", "PURGE"], default: "ARCHIVE" },
  
  // Operational rules
  requiresApproval: { type: Boolean, default: true },
  exportPermissions: { type: [String], default: ["admin", "institute_admin"] }, // Roles allowed to export raw data
  strictValidation: { type: Boolean, default: true }, // Whether to enforce schema bounds strictly
  
  lastUpdatedBy: { type: String, required: true },
}, {
  timestamps: true,
  collection: "governance_policies",
});

// One policy per category per institute
governancePolicySchema.index({ instituteId: 1, documentCategory: 1 }, { unique: true });

module.exports = mongoose.model("GovernancePolicy", governancePolicySchema);
