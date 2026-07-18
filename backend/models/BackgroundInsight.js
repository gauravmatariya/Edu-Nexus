/**
 * models/BackgroundInsight.js — Stores findings from background intelligence.
 *
 * Background services detect issues and store them here for non-intrusive
 * user review: duplicates, missing data, stale records, optimization hints.
 */
const mongoose = require("mongoose");

const backgroundInsightSchema = new mongoose.Schema(
  {
    instituteId: { type: String, default: "", index: true },
    userId:      { type: String, default: "" },       // target user (if applicable)

    type: {
      type: String,
      required: true,
      enum: [
        "duplicate_record",
        "missing_data",
        "stale_record",
        "kb_optimization",
        "validation_warning",
        "profile_incomplete",
        "data_conflict",
      ],
      index: true,
    },

    severity: {
      type: String,
      default: "info",
      enum: ["info", "warning", "critical"],
    },

    title:       { type: String, required: true },
    description: { type: String, default: "" },
    metadata:    { type: mongoose.Schema.Types.Mixed, default: {} },

    // Resolution tracking
    status: {
      type: String,
      default: "open",
      enum: ["open", "dismissed", "resolved"],
      index: true,
    },
    resolvedBy: { type: String, default: "" },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

backgroundInsightSchema.index({ instituteId: 1, status: 1, createdAt: -1 });
backgroundInsightSchema.index({ userId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("BackgroundInsight", backgroundInsightSchema);
