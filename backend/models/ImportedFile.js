/**
 * models/ImportedFile.js — Mongoose schema for AI-imported files.
 *
 * Stores the COMPLETE file data as JSON (not module-wise).
 * Detected modules are metadata references into the raw data.
 */

const mongoose = require("mongoose");

const detectedModuleSchema = new mongoose.Schema(
  {
    name:     { type: String, required: true },
    icon:     { type: String, default: "📁" },
    columns:  [String],
    rowCount: { type: Number, default: 0 },
  },
  { _id: false }
);

const importedFileSchema = new mongoose.Schema(
  {
    fileName:        { type: String, required: true },
    originalName:    { type: String, required: true },
    fileType:        { type: String, required: true, enum: ["xlsx", "csv", "json", "xls", "tsv"] },
    uploadedBy:      { type: String, required: true },
    uploadedByUserId: { type: String, required: true, index: true }, // User ID for robust ownership verification
    uploadedAt:      { type: Date, default: Date.now },
    totalRecords:    { type: Number, default: 0 },
    totalColumns:    { type: Number, default: 0 },
    detectedModules: [detectedModuleSchema],
    columnHeaders:   [String],
    rawData:         { type: mongoose.Schema.Types.Mixed, required: true }, // Full parsed JSON
    fileSize:        { type: Number, default: 0 }, // bytes
    // Institute isolation — saved at upload time so institute_admin can list all
    // files uploaded by any user in their institute.
    instituteName:   { type: String, default: "", index: true },
  },
  {
    timestamps: true,
    collection: "imported_files",
  }
);

// Indexes for efficient queries
importedFileSchema.index({ uploadedBy: 1, uploadedAt: -1 });
importedFileSchema.index({ uploadedByUserId: 1, uploadedAt: -1 });
importedFileSchema.index({ instituteName: 1, uploadedAt: -1 });
importedFileSchema.index({ uploadedAt: -1 });

module.exports = mongoose.model("ImportedFile", importedFileSchema);
