const mongoose = require("mongoose");

const activityRecordSchema = new mongoose.Schema(
  {
    moduleName: { type: String, required: true },
    sheetSection: { type: String, required: true },
    // userUUID — the UUID string from our JWT / User.userId field
    userUUID: { type: String, required: true, index: true },
    // userId — kept as ObjectId ref for compatibility with old records (may be null)
    userId: { type: mongoose.Schema.Types.Mixed, default: null },
    owner: { type: String, default: "Default" },
    formFields: { type: Object, default: {} },
    instituteId: { type: String, default: "" },
    universityId: { type: String, default: "" },
    sourceDocumentId: { type: String, default: "", index: true }, // Links directly to SourceDocument.documentId
    
    // Phase 4: Lifecycle and Workflow
    status: { 
      type: String, 
      enum: ['Draft', 'Under Review', 'Pending Approval', 'Approved', 'Published', 'Archived', 'Deprecated'], 
      default: 'Draft' 
    },
    workflowHistory: [{
      status: String,
      timestamp: { type: Date, default: Date.now },
      userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      comments: String
    }],
    validationState: {
      isValid: { type: Boolean, default: false },
      errors: { type: Array, default: [] }
    }
  },
  { timestamps: true }
);

// Removed the unique constraint on userUUID + moduleName to allow multiple distinct submissions
activityRecordSchema.index({ userUUID: 1, createdAt: -1 });
activityRecordSchema.index({ moduleName: 1 });
activityRecordSchema.index({ status: 1 });
activityRecordSchema.index({ createdAt: -1 });

module.exports = mongoose.model("ActivityRecord", activityRecordSchema);
