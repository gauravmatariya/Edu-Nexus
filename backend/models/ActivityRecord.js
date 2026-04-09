const mongoose = require("mongoose");

const activityRecordSchema = new mongoose.Schema(
  {
    moduleName: { type: String, required: true },
    sheetSection: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    owner: { type: String, default: "Default" }, // For scoping if needed (e.g., student/faculty username)
    formFields: { type: Object, default: {} }, // The actual form data stored as JSON
    instituteId: { type: String, default: "" }, // For scalability 
    universityId: { type: String, default: "" }, // For scalability
  },
  { timestamps: true }
);

// Performance Indexes
activityRecordSchema.index({ moduleName: 1 });
activityRecordSchema.index({ owner: 1 });
activityRecordSchema.index({ userId: 1 });
activityRecordSchema.index({ instituteId: 1 });
activityRecordSchema.index({ universityId: 1 });
activityRecordSchema.index({ createdAt: -1 });

module.exports = mongoose.model("ActivityRecord", activityRecordSchema);
