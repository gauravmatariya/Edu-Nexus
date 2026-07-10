const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    userId:        { type: String, required: true, index: true },
    instituteName: { type: String, default: "" },          // institute isolation
    type:          { type: String, enum: ["module_assigned", "announcement"], default: "announcement" },
    title:         { type: String, default: "" },
    message:       { type: String, required: true },
    moduleId:      { type: String, default: "" },          // moduleId (for single module_assigned)
    assignmentId:  { type: String, default: "" },          // AssignedModule._id string (single form)
    batchId:       { type: String, default: "" },          // batch UUID (for module bundle notifications)
    batchName:     { type: String, default: "" },          // admin-provided bundle name
    read:          { type: Boolean, default: false }
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
notificationSchema.index({ instituteName: 1 });
notificationSchema.index({ batchId: 1 });

module.exports = mongoose.model("Notification", notificationSchema);
