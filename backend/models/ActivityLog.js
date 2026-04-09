/**
 * models/ActivityLog.js — Audit trail for every workflow action.
 *
 * Stores a record each time a request is created, approved,
 * rejected, or follow-up is triggered.
 */

const mongoose = require("mongoose");

const activityLogSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: [
        "request_created",
        "request_approved",
        "request_rejected",
        "request_follow_up",
        "data_executed",
      ],
      required: true,
    },
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: "Request", default: null },
    userId:    { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    username:  { type: String, default: "" },
    role:      { type: String, default: "" },
    details:   { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ requestId: 1 });

const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);

module.exports = { ActivityLog };
