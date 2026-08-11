/**
 * KnowledgeRecord.js — Field-level knowledge storage.
 *
 * Every form field submitted by any user becomes an independent
 * KnowledgeRecord. This powers the Enterprise Knowledge Base:
 *   - Version history (version increments on update)
 *   - Soft delete (status: "archived" instead of removal)
 *   - Smart field standardization (standardKey)
 *   - Profile engine aggregation
 *   - AI search and auto-fill in Phase 3
 */
const mongoose = require("mongoose");

const knowledgeRecordSchema = new mongoose.Schema(
  {
    // ── Provenance ──────────────────────────────────────────────────
    instituteId:   { type: String, required: true, index: true },
    department:    { type: String, default: "" },
    userId:        { type: String, required: true, index: true },  // userUUID
    moduleId:      { type: String, required: true },
    recordId:      { type: String, required: true },               // ActivityRecord._id

    // ── Field Identity ──────────────────────────────────────────────
    fieldName:     { type: String, required: true },
    fieldLabel:    { type: String, default: "" },
    fieldType:     { type: String, default: "text" },
    standardKey:   { type: String, default: "", index: true },     // normalized key

    // ── Value ───────────────────────────────────────────────────────
    value:         { type: mongoose.Schema.Types.Mixed, default: "" },

    // ── Versioning ──────────────────────────────────────────────────
    version:       { type: Number, default: 1 },
    status:        { type: String, enum: ["active", "archived"], default: "active", index: true },

    // ── Metadata ────────────────────────────────────────────────────
    confidence:    { type: Number, default: 1.0, min: 0, max: 1 },
    confidenceDetails: {
      deterministic: { type: Number, default: 0 },
      statistical:   { type: Number, default: 0 },
      semantic:      { type: Number, default: 0 },
      historical:    { type: Number, default: 0 },
    },
    explainability: { type: String, default: "" }, // Human readable reasoning
    dataSource:    { type: String, enum: ["manual", "ai", "import", "auto_fill"], default: "manual" },
    createdBy:     { type: String, default: "" },
    updatedBy:     { type: String, default: "" },

    // ── Semantic Graph ──────────────────────────────────────────────
    edges: [{
      targetId: { type: String }, // Can be another KnowledgeRecord, Module, User, etc.
      relationshipType: { type: String }, // e.g., belongs_to_department, authored_by_faculty, extracted_from_document
      weight: { type: Number, default: 1.0 }
    }],

    // ── Original Context ────────────────────────────────────────────
    originalModule: { type: String, default: "" },
    originalForm:   { type: String, default: "" },

    // ── Smart BIN & Auto-Fill Learning ─────────────────────────────
    // How many times the identical value was re-submitted (dedup signal)
    occurrenceCount:   { type: Number, default: 1 },
    // How many times Auto-Fill successfully used this record (and was approved)
    successCount:      { type: Number, default: 0 },
    // When was this value last successfully used by Auto-Fill
    lastSuccessfulUse: { type: Date, default: null },
    // Where did the archive originate? 'bin' = moved to Recycle Bin; 'manual' = deleted by user
    archiveSource:     { type: String, enum: ["bin", "manual", "superseded"], default: "manual" },
  },
  { timestamps: true }
);

// ── Compound indexes for fast lookups ───────────────────────────────────
// Deduplication: find existing active record for a specific field
knowledgeRecordSchema.index(
  { instituteId: 1, userId: 1, moduleId: 1, fieldName: 1, status: 1 },
  { name: "dedup_lookup" }
);

// Profile engine: all active fields for a user in an institute
knowledgeRecordSchema.index(
  { instituteId: 1, userId: 1, status: 1, standardKey: 1 },
  { name: "profile_lookup" }
);

// Search: by institute + standardKey
knowledgeRecordSchema.index(
  { instituteId: 1, standardKey: 1, status: 1 },
  { name: "search_by_key" }
);

// Version history: all versions of a field
knowledgeRecordSchema.index(
  { instituteId: 1, userId: 1, moduleId: 1, fieldName: 1 },
  { name: "version_history" }
);

// Text search index for value lookups
knowledgeRecordSchema.index(
  { value: "text", fieldLabel: "text", originalModule: "text" },
  { name: "text_search", default_language: "english" }
);

// BIN/historical knowledge: fast lookup of archived records by institute + standardKey
knowledgeRecordSchema.index(
  { instituteId: 1, standardKey: 1, status: 1, version: -1 },
  { name: "archived_knowledge_lookup" }
);

// Auto-Fill success ranking: find most-used successful mappings
knowledgeRecordSchema.index(
  { instituteId: 1, userId: 1, standardKey: 1, successCount: -1 },
  { name: "autofill_success_rank" }
);

module.exports = mongoose.model("KnowledgeRecord", knowledgeRecordSchema);
