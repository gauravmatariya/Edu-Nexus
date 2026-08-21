const mongoose = require("mongoose");

const activityRecordSchema = new mongoose.Schema(
  {
    // ── Core Identity ──────────────────────────────────────────────────────
    moduleName:   { type: String, required: true },   // human-readable name (kept for BC)
    moduleId:     { type: String, default: "",  index: true }, // FK → Module.moduleId (Phase 4)
    sheetSection: { type: String, required: true },

    // ── Submitter ──────────────────────────────────────────────────────────
    // userUUID — the UUID string from our JWT / User.userId field
    userUUID:     { type: String, required: true, index: true },
    // userId — kept as Mixed ref for compatibility with old records (may be null)
    userId:       { type: mongoose.Schema.Types.Mixed, default: null },
    owner:        { type: String, default: "Default" },

    // ── Scope ──────────────────────────────────────────────────────────────
    instituteId:      { type: String, default: "",  index: true },
    universityId:     { type: String, default: "" },
    sourceDocumentId: { type: String, default: "",  index: true },

    // ── Data ───────────────────────────────────────────────────────────────
    formFields:  { type: Object,  default: {} },
    // draftPayload: last autosaved field values before final submission
    // Never cleared after submission so recovery is always possible.
    draftPayload: { type: mongoose.Schema.Types.Mixed, default: null },
    // lastAutosavedAt: used in the DraftRecoveryBanner
    lastAutosavedAt: { type: Date, default: null },

    // ── Attachments (file-type fields) ────────────────────────────────────
    attachments: [{
      _id:        false,
      fieldName:  { type: String },
      fileName:   { type: String },
      fileKey:    { type: String },    // S3 / GridFS key
      mimeType:   { type: String },
      sizeBytes:  { type: Number },
      uploadedAt: { type: Date, default: Date.now },
    }],

    // ── Lifecycle / Workflow ───────────────────────────────────────────────
    status: {
      type: String,
      enum: [
        "Draft",
        "Under Review",
        "Pending Approval",
        "Approved",
        "Published",
        "Archived",
        "Deprecated",
        "Rejected",          // Phase 4: added so rejection is tracked, not erased
      ],
      default: "Draft",
      index:   true,
    },
    version:     { type: Number, default: 1 },

    // Workflow actor references
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectedBy:  { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

    // Workflow timestamps
    submittedAt: { type: Date, default: null },
    approvedAt:  { type: Date, default: null },
    rejectedAt:  { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    archivedAt:  { type: Date, default: null },

    workflowHistory: [{
      _id:       false,
      status:    { type: String },
      timestamp: { type: Date, default: Date.now },
      userId:    { type: mongoose.Schema.Types.Mixed },  // ObjectId or UUID string
      comments:  { type: String, default: "" },
    }],

    // ── Validation State ───────────────────────────────────────────────────
    validationState: {
      isValid:       { type: Boolean, default: false },
      errors:        { type: Array,   default: [] },  // [{field, code, message, severity}]
      lastValidated: { type: Date,    default: null },
    },

    // ── Recycle Bin (Soft-Delete) ──────────────────────────────────────────
    inRecycleBin: { type: Boolean, default: false, index: true },
    binId:        { type: String, default: null, index: true },

    // ── Import Metadata ────────────────────────────────────────────────────
    // Marks records that were auto-created from an imported Excel/CSV file
    importedFromFile: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

// ── Indexes ──────────────────────────────────────────────────────────────────
// Primary access pattern: all records for an institute, by status and date
activityRecordSchema.index({ instituteId: 1, status: 1, createdAt: -1 });
// Module-scoped queries (Data Manager module view)
activityRecordSchema.index({ moduleId: 1, instituteId: 1, status: 1 });
// User's own records
activityRecordSchema.index({ userUUID: 1, createdAt: -1 });
// Module name fallback (BC)
activityRecordSchema.index({ moduleName: 1 });
// Pending workflow actions
activityRecordSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("ActivityRecord", activityRecordSchema);
