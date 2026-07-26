const mongoose = require("mongoose");

const bundleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    icon: { type: String, default: "📁" },
    subtitle: { type: String, default: "" },
    accentGrad: { type: String, default: "linear-gradient(135deg, #10b981, #06b6d4)" },
    accentColor: { type: String, default: "#10b981" },
    isDefault: { type: Boolean, default: false },
    createdByUserId: { type: String, required: true },
    instituteName: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Bundle", bundleSchema);
