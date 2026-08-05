/**
 * models/CollectionBin.js — Orchestrator for the Recycle Bin Architecture.
 *
 * This model tracks deleted collections (Bundles).
 * The actual data (Modules, ActivityRecords, ModuleTemplates, AssignedModules)
 * remains in their respective collections but are flagged with:
 *    inRecycleBin: true
 *    binId: <this bin's binId>
 *
 * Active Data Manager paths enforce { inRecycleBin: { $ne: true } }
 * to completely isolate active workflows from the recycle bin.
 */

const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Generate a unique bin ID ──────────────────────────────────────────────────
function generateBinId() {
  const now    = new Date();
  const ymd    = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `BIN_${ymd}_${suffix}`;
}

const collectionBinSchema = new mongoose.Schema({
  // ── Identity ────────────────────────────────────────────────────────────────
  binId: {
    type:     String,
    required: true,
    unique:   true,
    default:  generateBinId,
    index:    true,
  },

  // Original Bundle identity
  originalBundleId: { type: String, required: true, index: true },

  // Permanent immutable ID (COLL_YYYYMMDD_XXX)
  immutableCollId: { type: String, default: null, index: true },

  // ── Collection metadata for UI ───────────────────────────────────────────────
  name:          { type: String, required: true },
  icon:          { type: String, default: "📁" },
  subtitle:      { type: String, default: "" },
  accentGrad:    { type: String, default: "" },
  accentColor:   { type: String, default: "" },
  instituteName: { type: String, required: true, index: true },

  // ── Deletion stats (for display) ─────────────────────────────────────────────
  moduleCount:      { type: Number, default: 0 },
  recordCount:      { type: Number, default: 0 },
  templateCount:    { type: Number, default: 0 },
  assignmentCount:  { type: Number, default: 0 },

  // Arrays of IDs kept for cross-referencing
  moduleIds:        { type: [String], default: [] },
  sourceDocumentIds:{ type: [String], default: [] },

  // ── Deletion metadata ────────────────────────────────────────────────────────
  deletedAt: { type: Date, required: true, default: Date.now },
  deletedBy: { type: String, required: true },   // userId
  deleteReason: { type: String, default: "" },

  // ── Auto-purge ───────────────────────────────────────────────────────────────
  expiresAt: { type: Date, default: null, index: true },

  // ── Lifecycle ────────────────────────────────────────────────────────────────
  status: {
    type:    String,
    enum:    ["SOFT_DELETED", "RESTORED", "PERMANENTLY_DELETED"],
    default: "SOFT_DELETED",
    index:   true,
  },

  restoredAt: { type: Date, default: null },
  restoredBy: { type: String, default: null },   // userId

  permanentlyDeletedAt: { type: Date, default: null },
  permanentlyDeletedBy: { type: String, default: null },
}, {
  timestamps: true,
  collection: "collection_bin",
});

collectionBinSchema.index({ instituteName: 1, status: 1, deletedAt: -1 });
collectionBinSchema.index({ immutableCollId: 1, status: 1 });

module.exports = mongoose.model("CollectionBin", collectionBinSchema);
