/**
 * routes/insights.js — Background intelligence insights.
 *
 * GET /api/insights — Returns background insights for the admin.
 * PUT /api/insights/:id/status — Update insight status (dismissed, resolved).
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const BackgroundInsight = require("../models/BackgroundInsight");

// ── GET /api/insights ──────────────────────────────────────────────────
router.get(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const instituteId = req.user.instituteName || "";
      const { status = "open" } = req.query;

      const query = { status };
      if (req.user.role !== "super_admin" && req.user.role !== "university_admin") {
        query.instituteId = instituteId;
      }

      const insights = await BackgroundInsight.find(query)
        .sort({ severity: -1, createdAt: -1 })
        .lean();

      res.json({ success: true, insights });
    } catch (err) {
      console.error("GET /api/insights error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── PUT /api/insights/:id/status ───────────────────────────────────────
router.put(
  "/:id/status",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { status } = req.body;
      if (!["open", "dismissed", "resolved"].includes(status)) {
        return res.status(400).json({ success: false, error: "Invalid status." });
      }

      const insight = await BackgroundInsight.findById(req.params.id);
      if (!insight) {
        return res.status(404).json({ success: false, error: "Insight not found." });
      }

      // Check access
      if (req.user.role !== "super_admin" && req.user.role !== "university_admin") {
        if (insight.instituteId !== req.user.instituteName) {
          return res.status(403).json({ success: false, error: "Unauthorized." });
        }
      }

      insight.status = status;
      if (status !== "open") {
        insight.resolvedBy = req.user.userId;
        insight.resolvedAt = new Date();
      } else {
        insight.resolvedBy = "";
        insight.resolvedAt = null;
      }
      await insight.save();

      res.json({ success: true, insight });
    } catch (err) {
      console.error("PUT /api/insights/:id/status error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
