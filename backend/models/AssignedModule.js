const mongoose = require("mongoose");

const assignedModuleSchema = new mongoose.Schema(
  {
    moduleId: { type: String, required: true },
    userId: { type: String, required: true, index: true }, // The faculty's userId
    instituteName: { type: String, default: "" },
    assignedBy: { type: String, required: true } // userId of the admin
  },
  { timestamps: true }
);

module.exports = mongoose.model("AssignedModule", assignedModuleSchema);
