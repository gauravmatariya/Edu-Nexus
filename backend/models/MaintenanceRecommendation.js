/**
 * models/MaintenanceRecommendation.js — Proactive maintenance tracking.
 *
 * The maintenanceAnalyzer service generates these documents when it detects
 * operational issues before they become visible to institutional users.
 */

const mongoose = require("mongoose");

const maintenanceRecommendationSchema = new mongoose.Schema(
  {
    // ── Classification ────────────────────────────────────────────────────
    severity: {
      type:     String,
      enum:     ["critical", "high", "medium", "low", "info"],
      required: true,
      index:    true,
    },
    category: {
      type:     String,
      required: true,
      enum: [
        "database_performance",
        "storage_capacity",
        "security_risk",
        "dependency_obsolescence",
        "ai_accuracy_drift",
        "knowledge_base_health",
        "infrastructure_bottleneck",
        "index_efficiency",
        "session_hygiene",
        "backup_health",
        "queue_health",
        "api_performance",
        "configuration_drift",
        "other",
      ],
      index: true,
    },

    // ── Content ───────────────────────────────────────────────────────────
    title:           { type: String, required: true },
    description:     { type: String, required: true },
    suggestedAction: { type: String, required: true },
    impact:          { type: String },           // Human-readable impact if not addressed
    effort:          { type: String, enum: ["minutes", "hours", "days", "weeks"] },

    // ── Detection metadata ────────────────────────────────────────────────
    detectedAt: { type: Date, default: Date.now, index: true },
    detectedBy: { type: String, default: "maintenanceAnalyzer" },  // Service name
    metadata:   { type: Object, default: {} },   // Raw diagnostic data

    // ── Auto-resolution ───────────────────────────────────────────────────
    autoResolvable: { type: Boolean, default: false },
    autoResolved:   { type: Boolean, default: false },
    autoResolvedAt: { type: Date },

    // ── Manual resolution ─────────────────────────────────────────────────
    resolvedAt: { type: Date },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    resolution: { type: String },               // What was done

    // ── Suppression (for known/accepted issues) ───────────────────────────
    suppressed:   { type: Boolean, default: false },
    suppressedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    suppressedAt: { type: Date },
    suppressReason: { type: String },

    // ── Recurrence tracking ───────────────────────────────────────────────
    occurrenceCount: { type: Number, default: 1 },
    lastOccurrence:  { type: Date, default: Date.now },
    firstOccurrence: { type: Date, default: Date.now },

    // ── Deduplication key ─────────────────────────────────────────────────
    fingerprint: { type: String, index: true },  // Hash of category + title for dedup
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Only show active (unresolved, unsuppressed) recommendations
maintenanceRecommendationSchema.index(
  { resolvedAt: 1, suppressed: 1, severity: 1, detectedAt: -1 }
);

// TTL: Auto-purge resolved recommendations after 90 days
maintenanceRecommendationSchema.index(
  { resolvedAt: 1 },
  { expireAfterSeconds: 7776000, partialFilterExpression: { resolvedAt: { $exists: true } } }
);

module.exports = mongoose.model("MaintenanceRecommendation", maintenanceRecommendationSchema);
