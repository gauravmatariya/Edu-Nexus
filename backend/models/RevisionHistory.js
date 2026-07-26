/**
 * models/RevisionHistory.js — Immutable universal version control.
 *
 * Stores full or delta snapshots of documents (SourceDocument, Module, ActivityRecord, etc.)
 * Provides a universal ledger of what changed, when, and by whom.
 */
const mongoose = require("mongoose");

const revisionHistorySchema = new mongoose.Schema({
  entityId: { type: String, required: true, index: true },
  entityType: { type: String, required: true, index: true }, // e.g., 'SourceDocument', 'Module', 'ActivityRecord'
  
  // Snapshots (For large documents, incremental deltas might be used, but full JSON is simpler initially)
  snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  
  // Diff from previous version (can be populated async to save space)
  diff: { type: mongoose.Schema.Types.Mixed },
  
  // Versioning & Provenance
  version: { type: Number, required: true },
  modifiedBy: { type: String, required: true }, // User ID
  reason: { type: String, default: "" },        // Why the change occurred (e.g., 'Admin Edit', 'AI Regeneration')
  
  // Tamper detection
  hash: { type: String, required: true },       // SHA-256 of the snapshot + previous hash
  
  instituteId: { type: String, default: "", index: true },
}, {
  timestamps: { createdAt: true, updatedAt: false }, // Immutable, append-only
  collection: "revision_history",
});

// Indexes for fast history retrieval
revisionHistorySchema.index({ entityId: 1, version: -1 });
revisionHistorySchema.index({ instituteId: 1, entityType: 1, createdAt: -1 });

module.exports = mongoose.model("RevisionHistory", revisionHistorySchema);
