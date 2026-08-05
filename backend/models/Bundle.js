const mongoose = require("mongoose");
const crypto   = require("crypto");

/**
 * Generate a permanent, immutable collection ID.
 * Format: COLL_YYYYMMDD_XXX  (date + 3-char random uppercase hex)
 * This ID is stamped once at creation and NEVER changes.
 */
function generateImmutableCollId() {
  const now    = new Date();
  const ymd    = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase().slice(0, 3);
  return `COLL_${ymd}_${suffix}`;
}

const bundleSchema = new mongoose.Schema(
  {
    name:            { type: String, required: true },
    icon:            { type: String, default: "📁" },
    subtitle:        { type: String, default: "" },
    accentGrad:      { type: String, default: "linear-gradient(135deg, #10b981, #06b6d4)" },
    accentColor:     { type: String, default: "#10b981" },
    isDefault:       { type: Boolean, default: false },
    createdByUserId: { type: String, required: true },
    instituteName:   { type: String, default: "" },

    // Permanent immutable ID — generated once at creation, NEVER changes.
    // Survives delete → Recycle Bin → restore cycles.
    // Legacy bundles created before this field will have null; populated lazily.
    immutableCollId: { type: String, default: null, index: true },

    // ── Recycle Bin (Soft-Delete) ──────────────────────────────────────────
    inRecycleBin: { type: Boolean, default: false, index: true },
    binId:        { type: String, default: null, index: true },
  },
  { timestamps: true }
);

// Expose the generator so routes can call Bundle.generateImmutableCollId()
bundleSchema.statics.generateImmutableCollId = generateImmutableCollId;

module.exports = mongoose.model("Bundle", bundleSchema);
