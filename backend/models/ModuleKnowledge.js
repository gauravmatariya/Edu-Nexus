/**
 * models/ModuleKnowledge.js — Institutional Module Structure Memory.
 *
 * Phase 3: Permanent knowledge repository for module "fingerprints".
 * Each record stores the structural identity of a module — its field
 * composition — so future uploads can detect similar or identical forms.
 *
 * Used by: moduleIntelligence.js (Jaccard similarity matching)
 * Written by: documents.js (generate-modules) after successful creation
 */

const mongoose = require("mongoose");

const moduleKnowledgeSchema = new mongoose.Schema(
  {
    // Institute isolation
    instituteId:    { type: String, required: true, index: true },

    // Identity
    moduleName:     { type: String, required: true },
    normalizedName: { type: String, required: true, index: true }, // lowercase slug for matching

    // Semantic classification
    category:       { type: String, default: "unknown" },

    // Fingerprint (sorted array of standardKeys for Jaccard comparison)
    fieldFingerprint: { type: [String], default: [] },

    // Full field definitions for reuse / template reconstruction
    fieldDefinitions: { type: mongoose.Schema.Types.Mixed, default: [] },

    // Provenance
    sourceDocumentId: { type: String, default: "" },
    sourceRef:        { type: mongoose.Schema.Types.Mixed, default: {} },
    linkedModuleId:   { type: String, default: "" },  // The Module._id this knowledge belongs to

    // Quality
    confidence:    { type: Number, default: 80 },
    qualityScore:  { type: Number, default: 100 },

    // Learning metadata
    usageCount: { type: Number, default: 1 },   // Incremented each time re-detected
    lastSeenAt:  { type: Date, default: Date.now },

    // Versioning
    version: { type: Number, default: 1 },
    versionHistory: [
      {
        _id: false,
        version:    { type: Number },
        fieldFingerprint: { type: [String], default: [] },
        changedAt:  { type: Date, default: Date.now },
        changedBy:  { type: String, default: "" },
        reason:     { type: String, default: "" },
      },
    ],
  },
  {
    timestamps: true,
    collection: "module_knowledge",
  }
);

// Fast duplicate lookup: find by institute + normalized name
moduleKnowledgeSchema.index({ instituteId: 1, normalizedName: 1 }, { unique: true });

// Analytics: list by category, most recently used first
moduleKnowledgeSchema.index({ instituteId: 1, category: 1, lastSeenAt: -1 });

module.exports = mongoose.model("ModuleKnowledge", moduleKnowledgeSchema);
