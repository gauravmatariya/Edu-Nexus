/**
 * routes/autoFill.js — AI Smart Auto Fill API endpoints.
 *
 * POST /api/autofill/analyze  — Proxy to Python AI Backend
 * POST /api/autofill/learn    — Proxy to Python AI Backend
 *
 * Both endpoints are institute-isolated and JWT-protected.
 */

const express = require("express");
const axios   = require("axios");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { logAuditAsync } = require("../services/auditService");
const { notifyAutoFillComplete, notifyMissingData } = require("../services/notificationService");

const PYTHON_AI_BASE = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";
const AUTOFILL_AI_URL = `${PYTHON_AI_BASE}/autofill`;
const KNOWLEDGE_AI_URL = `${PYTHON_AI_BASE}/knowledge`;

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/autofill/analyze
// Proxy to Python Backend
// ─────────────────────────────────────────────────────────────────────────────
router.post("/analyze", authenticateToken, async (req, res) => {
  try {
    const { moduleId, fields } = req.body || {};

    if (!moduleId || !Array.isArray(fields) || fields.length === 0) {
      return res.status(400).json({
        success: false,
        error: "moduleId and fields array are required.",
      });
    }

    const userId      = req.user.userId;
    const instituteId = req.user.instituteName || "";
    const isSuperAdmin = req.user.role === "super_admin";

    // Super admins operate globally — they have no single institute.
    // All other roles must have an institute context.
    if (!instituteId && !isSuperAdmin) {
      return res.status(400).json({
        success: false,
        error: "Institute context is required for auto-fill.",
      });
    }

    // Call Python Backend — translate camelCase → snake_case (Python schema)
    const response = await axios.post(`${AUTOFILL_AI_URL}/analyze`, {
      user_id:      userId,
      institute_id: instituteId || "global",
      module_id:    moduleId,
      fields:       fields
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 20000 // 20s timeout for auto-fill rapid requests
    });

    const result = response.data;
    
    // Flatten deep hierarchy from Python to match frontend expectations
    const autoFilled = [];
    const missing = [];
    const conflicts = [];
    
    if (result.module && result.module.forms) {
      for (const form of result.module.forms) {
        for (const section of (form.sections || [])) {
          for (const field of (section.fields || [])) {
            if (field.suggested_value !== null && field.suggested_value !== undefined) {
              autoFilled.push({
                fieldName: field.name,
                suggestedValue: field.suggested_value,
                confidence: field.confidence,
                source: field.data_source,
                sourceModule: "Knowledge Base"
              });
            } else {
              missing.push({ fieldName: field.name });
            }
            if (field.conflict) {
              conflicts.push({
                fieldName: field.name,
                conflict: field.conflict
              });
            }
          }
        }
      }
    }
    
    const adaptedResult = {
      autoFilled,
      missing,
      conflicts,
      stats: result.stats || { total: 0, filled: 0, missing: 0 }
    };

    // Audit log (fire-and-forget)
    const stats = result.stats || { total: 0, filled: 0, missing: 0 };
    const fillPct = stats.total > 0
      ? Math.round((stats.filled / stats.total) * 100)
      : 0;
    logAuditAsync("auto_fill", userId, instituteId,
      `Auto-filled ${stats.filled}/${stats.total} fields for module ${moduleId}`,
      { moduleId, fillPercentage: fillPct, ...stats },
      { username: req.user.username || req.user.name, role: req.user.role, durationMs: 0 }
    );

    // Notifications (fire-and-forget)
    if (stats.filled > 0) {
      notifyAutoFillComplete(userId, instituteId, moduleId, stats.filled, stats.total);
    }
    if (stats.missing > 0) {
      notifyMissingData(userId, instituteId, moduleId, stats.missing);
    }

    return res.json(adaptedResult);
  } catch (err) {
    if (err.code === "ECONNABORTED") {
      console.error("[AutoFill Route] AI Engine timed out during auto-fill.");
      return res.status(504).json({ success: false, error: "Auto-fill timed out. The AI Engine took too long to respond." });
    } else if (err.code === "ECONNREFUSED") {
      console.error("[AutoFill Route] AI Engine is unavailable or down.");
      return res.status(503).json({ success: false, error: "The AI Engine is currently unavailable. Please try again later." });
    }
    
    // Check if it's a genuine internal node error (like a TypeError) rather than an AI Engine request error
    if (!err.response && !err.request) {
      console.error("[AutoFill Route] Internal Error:", err.stack || err.message);
    } else {
      console.error("POST /api/autofill/analyze error:", err.response?.data || err.message);
    }
    
    return res.status(500).json({
      success: false,
      error: "Auto-fill analysis failed connecting to AI Engine.",
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/autofill/learn
// Proxy to Python Backend
// ─────────────────────────────────────────────────────────────────────────────
router.post("/learn", authenticateToken, async (req, res) => {
  try {
    const { entries, moduleId } = req.body;

    if (!Array.isArray(entries) || entries.length === 0 || !moduleId) {
      return res.status(400).json({ success: false, error: "Invalid data for learning." });
    }

    const userId      = req.user.userId;
    const instituteId = req.user.instituteName || "";
    const isSuperAdmin = req.user.role === "super_admin";

    if (!instituteId && !isSuperAdmin) {
      return res.status(400).json({ success: false, error: "Institute context required." });
    }

    const response = await axios.post(`${AUTOFILL_AI_URL}/learn`, {
      user_id:      userId,
      institute_id: instituteId || "global",
      module_id:    moduleId,
      entries: entries.map(e => ({
        name: e.fieldName,
        value: e.value,
        type: e.type || "text",
        label: e.label || e.fieldName
      }))
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 10000 // 10s timeout for async learning ingestion
    });

    return res.json(response.data);
  } catch (err) {
    if (err.code === "ECONNABORTED" || err.code === "ECONNREFUSED") {
      console.warn("[AutoFill Route] AI Engine learning ingestion bypassed (connection failed).");
      return res.json({ success: true, warning: "AI Engine unavailable; learning skipped." });
    }
    console.error("POST /api/autofill/learn error:", err.response?.data || err.message);
    return res.status(500).json({
      success: false,
      error: "Failed to connect to AI Engine for learning.",
    });
  }
});

module.exports = router;
