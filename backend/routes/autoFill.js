/**
 * routes/autoFill.js — AI Smart Auto Fill API endpoints.
 *
 * POST /api/autofill/analyze  — Analyze fields and return auto-fill suggestions
 * POST /api/autofill/learn    — Save confirmed values back to Knowledge Base
 *
 * Both endpoints are institute-isolated and JWT-protected.
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { analyzeFields, learnValues } = require("../services/knowledge/autoFillService");
const { User } = require("../models/User");
const { logAuditAsync } = require("../services/auditService");
const { notifyAutoFillComplete, notifyMissingData, notifyKnowledgeUpdated } = require("../services/notificationService");

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/autofill/analyze
// Analyze module fields and return auto-fill suggestions with confidence scores
// ─────────────────────────────────────────────────────────────────────────────
router.post("/analyze", authenticateToken, async (req, res) => {
  try {
    const { moduleId, fields } = req.body;

    if (!moduleId || !Array.isArray(fields) || fields.length === 0) {
      return res.status(400).json({
        success: false,
        error: "moduleId and fields array are required.",
      });
    }

    const userId      = req.user.userId;
    const instituteId = req.user.instituteName || "";

    if (!instituteId) {
      return res.status(400).json({
        success: false,
        error: "Institute context is required for auto-fill.",
      });
    }

    // Lookup user department
    let department = "";
    try {
      const user = await User.findOne(
        { userId },
        { department: 1 }
      ).lean();
      department = user?.department || "";
    } catch (lookupErr) {
      console.error("[AutoFill] User lookup error:", lookupErr.message);
    }

    const result = await analyzeFields({
      userId,
      instituteId,
      moduleId,
      department,
      fields,
    });

    // Audit log (fire-and-forget)
    const fillPct = result.stats.total > 0
      ? Math.round((result.stats.filled / result.stats.total) * 100)
      : 0;
    logAuditAsync("auto_fill", userId, instituteId,
      `Auto-filled ${result.stats.filled}/${result.stats.total} fields for module ${moduleId}`,
      { moduleId, fillPercentage: fillPct, ...result.stats },
      { username: req.user.username || req.user.name, role: req.user.role, durationMs: 0 }
    );

    // Notifications (fire-and-forget)
    if (result.stats.filled > 0) {
      notifyAutoFillComplete(userId, instituteId, moduleId, result.stats.filled, result.stats.total);
    }
    if (result.stats.missing > 0) {
      notifyMissingData(userId, instituteId, moduleId, result.stats.missing);
    }

    return res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.error("POST /api/autofill/analyze error:", err.message);
    return res.status(500).json({
      success: false,
      error: "Auto-fill analysis failed: " + err.message,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/autofill/learn
// Save confirmed auto-fill values back to the Knowledge Base
// ─────────────────────────────────────────────────────────────────────────────
router.post("/learn", authenticateToken, async (req, res) => {
  try {
    const { entries, moduleId } = req.body;

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({
        success: false,
        error: "entries array is required.",
      });
    }

    const userId      = req.user.userId;
    const instituteId = req.user.instituteName || "";
    const username    = req.user.username || req.user.name || "";

    if (!instituteId) {
      return res.status(400).json({
        success: false,
        error: "Institute context is required for learning.",
      });
    }

    // Lookup user department
    let department = "";
    try {
      const user = await User.findOne(
        { userId },
        { department: 1 }
      ).lean();
      department = user?.department || "";
    } catch (lookupErr) {
      console.error("[AutoFill] User lookup error:", lookupErr.message);
    }

    const result = await learnValues({
      userId,
      instituteId,
      moduleId: moduleId || "auto_fill",
      department,
      username,
      entries,
    });

    // Audit log (fire-and-forget)
    logAuditAsync("knowledge_update", userId, instituteId,
      `Learned ${result.learned} values from auto-fill (${result.skipped} skipped)`,
      { moduleId: moduleId || "auto_fill", learned: result.learned, skipped: result.skipped },
      { username: req.user.username || req.user.name, role: req.user.role }
    );

    // Notification (fire-and-forget)
    if (result.learned > 0) {
      notifyKnowledgeUpdated(userId, instituteId, result.learned);
    }

    return res.json({
      success: true,
      ...result,
      message: `Learned ${result.learned} new value${result.learned !== 1 ? "s" : ""}. ${result.skipped} already known.`,
    });
  } catch (err) {
    console.error("POST /api/autofill/learn error:", err.message);
    return res.status(500).json({
      success: false,
      error: "Learning failed: " + err.message,
    });
  }
});

module.exports = router;
