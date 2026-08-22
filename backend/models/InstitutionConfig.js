/**
 * models/InstitutionConfig.js — Per-institution configuration model.
 *
 * Enables guided onboarding for new universities without code modifications.
 * Stores all institutional customizations: academic structure, accreditation
 * frameworks, user roles, naming conventions, policies, and lifecycle state.
 */

const mongoose = require("mongoose");

const institutionConfigSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────────────────────────────
    institutionId: {
      type:     String,
      required: true,
      unique:   true,
      trim:     true,
      lowercase: true,
      match:    /^[a-z0-9_-]+$/,
      index:    true,
    },
    displayName: { type: String, required: true, trim: true },
    shortName:   { type: String, trim: true },             // e.g. "MIT", "IIT-B"
    logoUrl:     { type: String },
    websiteUrl:  { type: String },
    primaryColor:   { type: String, default: "#2563eb" },
    secondaryColor: { type: String, default: "#1e40af" },
    country:  { type: String, default: "India" },
    timezone: { type: String, default: "Asia/Kolkata" },

    // ── Academic structure ────────────────────────────────────────────────
    departments: [
      {
        id:          { type: String, required: true },
        name:        { type: String, required: true },
        code:        { type: String },
        headUserId:  { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        active:      { type: Boolean, default: true },
      },
    ],
    programTypes: [{ type: String }],  // ["UG", "PG", "PhD", "Diploma"]
    degreeTypes:  [{ type: String }],  // ["B.Tech", "M.Tech", "MBA", "PhD"]

    // ── Academic calendar ─────────────────────────────────────────────────
    academicCalendar: {
      yearType:       { type: String, enum: ["semester", "trimester", "annual"], default: "semester" },
      currentYear:    { type: String },    // e.g. "2025-26"
      semesterStart:  { type: Date },
      semesterEnd:    { type: Date },
      vacationPeriods: [{ from: Date, to: Date, label: String }],
    },

    // ── Accreditation frameworks ──────────────────────────────────────────
    accreditationFrameworks: [
      {
        id:          { type: String, required: true },  // "naac", "nba", "abet"
        name:        { type: String, required: true },
        region:      { type: String },
        active:      { type: Boolean, default: true },
        lastCycleAt: { type: Date },
        nextCycleAt: { type: Date },
        grade:       { type: String },    // Current accreditation grade
      },
    ],

    // ── Document & naming conventions ─────────────────────────────────────
    documentCategories: [
      {
        id:          { type: String, required: true },
        name:        { type: String, required: true },
        description: { type: String },
        required:    { type: Boolean, default: false },
        retentionDays: { type: Number },
      },
    ],
    namingConventions: {
      modulePattern: { type: String, default: "{dept}-{type}-{year}" },
      recordPattern: { type: String, default: "{dept}-{year}-{seq}" },
      filePattern:   { type: String, default: "{institution}-{category}-{date}" },
    },

    // ── Operational policies ──────────────────────────────────────────────
    policies: {
      maxFileSizeMb:      { type: Number, default: 20 },
      allowedFileTypes:   { type: [String], default: ["pdf", "docx", "xlsx", "png", "jpg"] },
      documentRetentionDays: { type: Number, default: 1825 },  // 5 years
      sessionTimeoutMins: { type: Number, default: 480 },      // 8 hours
      requireMfa:         { type: Boolean, default: false },
      allowStudentPortal: { type: Boolean, default: true },
      allowFacultyExport: { type: Boolean, default: true },
    },

    // ── Custom role definitions ───────────────────────────────────────────
    customRoles: [
      {
        roleId:      { type: String, required: true },
        displayName: { type: String, required: true },
        baseRole:    { type: String },    // Extends from which base role
        permissions: [{ type: String }],
        description: { type: String },
      },
    ],

    // ── Onboarding lifecycle ──────────────────────────────────────────────
    onboardingStatus: {
      type:    String,
      enum:    ["not_started", "in_progress", "pending_activation", "active", "suspended"],
      default: "not_started",
      index:   true,
    },
    onboardingStep: { type: Number, default: 0 },  // Wizard step (1-6)
    onboardingCompletedSteps: [{ type: Number }],
    onboardedBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    onboardedAt:  { type: Date },
    activatedBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    activatedAt:  { type: Date },
    suspendedAt:  { type: Date },
    suspendReason: { type: String },

    // ── Statistics ────────────────────────────────────────────────────────
    stats: {
      totalUsers:     { type: Number, default: 0 },
      totalDocuments: { type: Number, default: 0 },
      totalModules:   { type: Number, default: 0 },
      lastActivityAt: { type: Date },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Indexes (onboardingStatus index is declared inline on the field — do not repeat here)
institutionConfigSchema.index({ country: 1 });
institutionConfigSchema.index({ "accreditationFrameworks.id": 1 });

module.exports = mongoose.model("InstitutionConfig", institutionConfigSchema);
