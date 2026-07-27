/**
 * AnalyticsSnapshot.js — Pre-computed analytics snapshots for fast dashboard loading.
 *
 * Snapshots are computed by analyticsAggregator.js and stored here.
 * They support hierarchical retrieval: institution → department → faculty.
 * Time-series: one snapshot per period (month) per snapshotType.
 */
const mongoose = require("mongoose");

const analyticsSnapshotSchema = new mongoose.Schema(
  {
    // ── Identity ─────────────────────────────────────────────────────
    instituteId:    { type: String, required: true, index: true },
    snapshotType:   {
      type: String,
      enum: ["institution", "department", "faculty"],
      required: true,
      index: true
    },
    // For department snapshots: the department name
    // For faculty snapshots: the userId
    entityId:       { type: String, default: "", index: true },

    // ── Time Period ───────────────────────────────────────────────────
    period:         { type: String, required: true, index: true }, // e.g., "2026-07"
    computedAt:     { type: Date, default: Date.now, index: true },

    // ── Core Metrics ─────────────────────────────────────────────────
    metrics: {
      // Workforce
      totalFaculty:           { type: Number, default: 0 },
      totalStudents:          { type: Number, default: 0 },
      profileCompleteness:    { type: Number, default: 0 }, // 0-100%

      // Module Activity
      totalModulesAssigned:   { type: Number, default: 0 },
      modulesSubmitted:       { type: Number, default: 0 },
      modulesInProgress:      { type: Number, default: 0 },
      submissionRate:         { type: Number, default: 0 }, // 0-100%
      avgCompletionPct:       { type: Number, default: 0 }, // 0-100%

      // Knowledge Base
      knowledgeRecords:       { type: Number, default: 0 },
      knowledgeGrowth:        { type: Number, default: 0 }, // records added this period
      avgDataConfidence:      { type: Number, default: 0 }, // 0-1

      // Data Quality
      dataQualityScore:       { type: Number, default: 0 }, // 0-100
      duplicateRate:          { type: Number, default: 0 }, // 0-100%
      validationErrorRate:    { type: Number, default: 0 }, // 0-100%

      // AI Activity
      aiAutoFillCount:        { type: Number, default: 0 },
      aiSuccessRate:          { type: Number, default: 0 }, // 0-100%

      // Accreditation
      naacReadinessScore:     { type: Number, default: 0 }, // 0-100
      naacCriteriaComplete:   { type: Number, default: 0 }, // count
      nirfReadinessScore:     { type: Number, default: 0 },
      nbaReadinessScore:      { type: Number, default: 0 },

      // Institutional Health (composite)
      institutionalHealthScore: { type: Number, default: 0 }, // 0-100
    },

    // ── Breakdowns (department-level arrays for institution snapshots) ──
    departmentBreakdown: [{
      department:     { type: String },
      faculty:        { type: Number, default: 0 },
      students:       { type: Number, default: 0 },
      submissionRate: { type: Number, default: 0 },
      healthScore:    { type: Number, default: 0 },
    }],

    // ── Top Lists ─────────────────────────────────────────────────────
    topModules: [{
      moduleId:   { type: String },
      moduleName: { type: String },
      count:      { type: Number }
    }],

    topStandardKeys: [{
      key:   { type: String },
      count: { type: Number }
    }],

    // ── Risk Flags ─────────────────────────────────────────────────────
    riskFlags: [{
      type:        { type: String }, // "low_submission", "data_quality", "accreditation_gap"
      severity:    { type: String, enum: ["critical", "high", "medium", "low"] },
      description: { type: String },
      affectedEntity: { type: String }
    }],
  },
  { timestamps: true }
);

// Unique constraint: one snapshot per institute+type+entity+period
analyticsSnapshotSchema.index(
  { instituteId: 1, snapshotType: 1, entityId: 1, period: 1 },
  { unique: true, name: "unique_snapshot" }
);

// Fast lookups for dashboards
analyticsSnapshotSchema.index(
  { instituteId: 1, snapshotType: 1, period: -1 },
  { name: "dashboard_lookup" }
);

module.exports = mongoose.model("AnalyticsSnapshot", analyticsSnapshotSchema);
