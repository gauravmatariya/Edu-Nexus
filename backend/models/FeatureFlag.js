/**
 * models/FeatureFlag.js — Enterprise feature flag system.
 *
 * Enables staged rollouts, pilot deployments, kill switches,
 * and per-institution feature access without code deployments.
 */

const mongoose = require("mongoose");

const featureFlagSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────────────────────────────
    name: {
      type:     String,
      required: true,
      unique:   true,
      trim:     true,
      lowercase: true,
      match:    /^[a-z0-9_-]+$/,  // kebab-case or snake_case only
      index:    true,
    },
    displayName: { type: String, required: true },
    description: { type: String, required: true },

    // ── Global enablement ─────────────────────────────────────────────────
    enabled: {
      type:    Boolean,
      default: false,
      index:   true,
    },

    // ── Audience targeting ────────────────────────────────────────────────
    // Specific institutions that have the flag enabled (overrides global)
    enabledForInstitutions: [{ type: String }],

    // Specific roles that see the flag as enabled
    enabledForRoles: [
      {
        type: String,
        enum: ["super_admin", "university_admin", "institute_admin", "admin", "faculty", "student"],
      },
    ],

    // Percentage-based rollout (0-100)
    // Determined by hashing userId — same user always gets same result
    rolloutPercentage: {
      type:    Number,
      default: 0,
      min:     0,
      max:     100,
    },

    // ── Environment controls ──────────────────────────────────────────────
    enabledInEnvironments: {
      type:    [String],
      default: ["production", "staging", "development"],
    },

    // ── Lifecycle ─────────────────────────────────────────────────────────
    expiresAt: { type: Date },   // Flag auto-disables after this date

    // ── Governance ────────────────────────────────────────────────────────
    createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    modifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    // ── Metadata ──────────────────────────────────────────────────────────
    category: {
      type: String,
      enum: ["feature", "experiment", "kill_switch", "operational", "ui"],
      default: "feature",
    },
    tags: [{ type: String }],

    // ── Audit trail (embedded for flags — keeps them self-contained) ───────
    history: [
      {
        changedAt:   { type: Date, default: Date.now },
        changedBy:   { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        field:       { type: String },
        oldValue:    { type: mongoose.Schema.Types.Mixed },
        newValue:    { type: mongoose.Schema.Types.Mixed },
        reason:      { type: String },
      },
    ],
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// ── Instance method: Evaluate flag for a specific user context ──────────────
featureFlagSchema.methods.isEnabledFor = function (user, env = "production") {
  // Expired flags are always disabled
  if (this.expiresAt && new Date() > this.expiresAt) return false;

  // Environment check
  if (!this.enabledInEnvironments.includes(env)) return false;

  // Global kill switch
  if (!this.enabled && this.rolloutPercentage === 0 && !this.enabledForInstitutions.length && !this.enabledForRoles.length) {
    return false;
  }

  // Institution-specific override
  if (user.instituteName && this.enabledForInstitutions.includes(user.instituteName)) return true;

  // Role-specific access
  if (this.enabledForRoles.length && this.enabledForRoles.includes(user.role)) return true;

  // Global flag
  if (this.enabled) return true;

  // Percentage rollout — deterministic hash of userId
  if (this.rolloutPercentage > 0 && user.userId) {
    const hash = Array.from(String(user.userId)).reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return (hash % 100) < this.rolloutPercentage;
  }

  return false;
};

module.exports = mongoose.model("FeatureFlag", featureFlagSchema);
