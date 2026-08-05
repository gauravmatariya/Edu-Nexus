const mongoose = require("mongoose");

const fieldSchema = new mongoose.Schema({
  name:     { type: String },
  label:    { type: String },
  type:     { type: String, default: "text" },   // no enum restriction — stores all types
  required: { type: Boolean, default: false },
  options:  [String],
}, { _id: false });


const assignedModuleSchema = new mongoose.Schema(
  {
    // Module reference
    moduleId:      { type: String, required: true },
    moduleName:    { type: String, default: "" },
    moduleIcon:    { type: String, default: "📋" },
    moduleFields:  [fieldSchema],    // snapshot of fields at time of send

    // ── Batch / Bundle grouping ──────────────────────────────────────
    // When admin sends multiple forms as one module bundle, all assignments
    // in that batch share the same batchId and batchName.
    // Single-form sends have batchId = "" (legacy / standalone).
    batchId:       { type: String, default: "" },   // UUID identifying the bundle
    batchName:     { type: String, default: "" },   // admin-provided module name

    // Target user
    userId:        { type: String, required: true, index: true },
    userName:      { type: String, default: "" },

    // Institute isolation
    instituteName: { type: String, default: "", index: true },

    // Assigned by
    assignedBy:    { type: String, required: true },   // userId of admin
    assignedByName:{ type: String, default: "" },

    // Progress & submission
    status:        { type: String, enum: ["pending", "in_progress", "submitted"], default: "pending" },
    formData:      { type: Object, default: {} },       // saved progress / final submission
    submittedAt:   { type: Date, default: null },

    // ── Recycle Bin (Soft-Delete) ──────────────────────────────────────────
    inRecycleBin: { type: Boolean, default: false, index: true },
    binId:        { type: String, default: null, index: true },
  },
  { timestamps: true }
);

assignedModuleSchema.index({ userId: 1, moduleId: 1 });
assignedModuleSchema.index({ instituteName: 1, moduleId: 1 });
assignedModuleSchema.index({ assignedBy: 1 });
assignedModuleSchema.index({ batchId: 1 });

module.exports = mongoose.model("AssignedModule", assignedModuleSchema);
