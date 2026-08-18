const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    userId:        { type: String, required: true, index: true },
    instituteName: { type: String, default: "" },          // institute isolation
    type:          { type: String, enum: ["module_assigned", "announcement", "auto_fill_complete", "missing_data", "export_ready", "template_updated", "knowledge_updated", "module_generated", "agent_task_completed", "agent_task_failed", "agent_task_waiting_input", "agent_task_waiting_confirmation"], default: "announcement" },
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
