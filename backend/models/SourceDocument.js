/**
 * models/SourceDocument.js — Central document tracking schema.
 *
 * This serves as the single source of truth for the document lifecycle.
 * Upload -> AI Analysis -> Module Generation -> Data Manager.
 */
const mongoose = require("mongoose");

const sourceDocumentSchema = new mongoose.Schema({
  documentId:       { type: String, required: true, unique: true, index: true },
  originalName:     { type: String, required: true },
  fileType:         { type: String, required: true },
  fileSize:         { type: Number, default: 0 },
  mimeType:         { type: String, default: "" },
  
  // Storage references
  fileData:         { type: Buffer }, // Store in Mongo for now (max 16MB constraint)
  
  // Uploader info
  uploadedBy:       { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
  uploadedByUserId: { type: String, index: true }, // User UUID string for compatibility
  instituteName:    { type: String, default: "", index: true },
  
  // Data Manager (Raw tabular extraction if applicable)
  rawData:          { type: mongoose.Schema.Types.Mixed }, 
  columnHeaders:    [String],
  totalRecords:     { type: Number, default: 0 },
  totalColumns:     { type: Number, default: 0 },
  fileName:         { type: String }, // Used by Data Manager
  detectedModules:  [{ type: mongoose.Schema.Types.Mixed }], // Used by Data Manager


  // AI Manager (Structured output from Python Engine)
  aiAnalysisResult: { type: mongoose.Schema.Types.Mixed },
  
  // Linkages
  linkedModules:    [{ type: String, index: true }], // Array of moduleIds
  linkedBundleId:   { type: String, default: null, index: true }, // Bundle created during module generation

  // Lifecycle
  status:           { 
    type: String, 
    enum: ["UPLOADED", "ANALYZING", "ANALYZED", "GENERATING", "MODULES_GENERATED", "FAILED"], 
    default: "UPLOADED" 
  },
  statusMessage:    { type: String, default: "" },

  // Archival & Governance
  archivalStatus:   { type: String, enum: ["ACTIVE", "ARCHIVED", "PURGED"], default: "ACTIVE" },
  retentionDate:    { type: Date }, // If populated, the document can be purged/archived after this date
  
  // Versioning
  currentVersion:   { type: Number, default: 1 },

  // Binary data lifecycle — cleared after modules are generated to free storage
  fileDataCleared:  { type: Boolean, default: false },

}, {
  timestamps: true,
  collection: "source_documents",
});

// Compound index for efficient institution-scoped document history queries
sourceDocumentSchema.index(
  { instituteName: 1, status: 1, createdAt: -1 },
  { name: "institute_history" }
);

module.exports = mongoose.model("SourceDocument", sourceDocumentSchema);
