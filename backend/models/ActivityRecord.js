const mongoose = require("mongoose");

const activityRecordSchema = new mongoose.Schema(
  {
    moduleName: { type: String, required: true },
    sheetSection: { type: String, required: true },
    // userUUID — the UUID string from our JWT / User.userId field
    // This is the PRIMARY lookup key for all per-user queries.
    userUUID: { type: String, required: true, index: true },
    // userId — kept as ObjectId ref for compatibility with old records (may be null)
    userId: { type: mongoose.Schema.Types.Mixed, default: null },
    owner: { type: String, default: "Default" },
    formFields: { type: Object, default: {} },
    instituteId: { type: String, default: "" },
    universityId: { type: String, default: "" },
    sourceDocumentId: { type: String, default: "", index: true }, // Links directly to SourceDocument.documentId
  },
  { timestamps: true }
);

activityRecordSchema.index({ userUUID: 1, moduleName: 1 });
activityRecordSchema.index({ userUUID: 1, createdAt: -1 });
activityRecordSchema.index({ moduleName: 1 });
activityRecordSchema.index({ createdAt: -1 });

module.exports = mongoose.model("ActivityRecord", activityRecordSchema);
