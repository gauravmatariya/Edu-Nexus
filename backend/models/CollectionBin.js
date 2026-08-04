/**
 * models/CollectionBin.js — Recycle Bin for deleted Collections (Bundles + Modules).
 *
 * When a Bundle (collection) is deleted, instead of leaving orphaned modules
 * floating in the DB, the system:
 *   1. Snapshots the bundle + all child module definitions here.
 *   2. Hard-deletes the live Bundle and all live Modules.
 *
 * Active Data Manager paths NEVER query this collection.
 * Only Recycle Bin UI paths read from here.
 *
 * Status lifecycle:
 *   SOFT_DELETED → RESTORED (via restore endpoint)
 *   SOFT_DELETED → PERMANENTLY_DELETED (via purge endpoint)
 */

const mongoose = require("mongoose");
const crypto   = require("crypto");

// ── Generate a unique immutable collection ID ─────────────────────────────────
function generateBinId() {
  const now    = new Date();
  const ymd    = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `BIN_${ymd}_${suffix}`;
}

// ── Module snapshot sub-schema ────────────────────────────────────────────────
// Stores just enough of the module definition to allow restoration.
const moduleSnapshotSchema = new mongoose.Schema({
  moduleId:        { type: String, required: true },
  immutableCollId: { type: String, default: null },
  name:            { type: String, required: true },
  icon:            { type: String, default: "📋" },
  sheetSection:    { type: String, default: "" },
  fields:          { type: mongoose.Schema.Types.Mixed, default: [] },
  role_access:     { type: [String], default: ["faculty", "student"] },
  instituteName:   { type: String, default: "" },
  category:        { type: String, default: "unknown" },
  semanticTags:    { type: [String], default: [] },
  hasTemplate:     { type: Boolean, default: false },
  templateVersion: { type: Number, default: 0 },
  bundleId:        { type: String, default: "" },
  version:         { type: Number, default: 1 },
  sourceDocumentId:{ type: String, default: null },
  aiConfidence:    { type: Number, default: 100 },
  qualityScore:    { type: Number, default: 100 },
  createdAt:       { type: Date, default: null },
}, { _id: false });

// ── Main CollectionBin schema ─────────────────────────────────────────────────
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

  // Permanent immutable ID (COLL_YYYYMMDD_XXX) — survives delete/restore cycles
  immutableCollId: { type: String, default: null, index: true },

  // ── Collection metadata ──────────────────────────────────────────────────────
  name:          { type: String, required: true },
  icon:          { type: String, default: "📁" },
  subtitle:      { type: String, default: "" },
  accentGrad:    { type: String, default: "" },
  accentColor:   { type: String, default: "" },
  instituteName: { type: String, required: true, index: true },

  // ── Module snapshots ─────────────────────────────────────────────────────────
  // Full snapshots of every module definition at the time of deletion.
  moduleSnapshots: { type: [moduleSnapshotSchema], default: [] },

  // Simple ID list for quick lookups
  moduleIds:        { type: [String], default: [] },
  sourceDocumentIds:{ type: [String], default: [] },

  // ── Deletion metadata ────────────────────────────────────────────────────────
  deletedAt: { type: Date, required: true, default: Date.now },
  deletedBy: { type: String, required: true },   // userId
  deleteReason: { type: String, default: "" },

  // ── Auto-purge ───────────────────────────────────────────────────────────────
  // null = keep indefinitely (default)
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

// ── Compound indexes ──────────────────────────────────────────────────────────
collectionBinSchema.index({ instituteName: 1, status: 1, deletedAt: -1 });
collectionBinSchema.index({ immutableCollId: 1, status: 1 });

module.exports = mongoose.model("CollectionBin", collectionBinSchema);
