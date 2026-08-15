/**
 * routes/copilot.js — AI Copilot & Recommendation Engine API endpoints.
 *
 * Proxy routes that forward requests to the Python AI Backend.
 */

const express = require("express");
const axios   = require("axios");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");

const COPILOT_AI_URL = process.env.COPILOT_AI_URL || "http://127.0.0.1:8000/api/v1/copilot";

function handleProxyError(err, res, route) {
  const isOffline = err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT" || !err.response;
  console.error(`[copilot] ${route} error:`, err.response?.data || err.message);
  if (isOffline) {
    return res.status(503).json({
      success: false,
      error: "AI Engine is offline.",
      code: "AI_ENGINE_OFFLINE",
    });
  }
  res.status(err.response?.status || 500).json({
    success: false,
    error: err.response?.data?.detail || err.response?.data?.error || "Failed to connect to AI Engine.",
  });
}

router.post("/recommendations", authenticateToken, async (req, res) => {
  try {
    const { moduleId, formId, sectionId, recentChanges } = req.body;
    const userId = req.user.userId;
    const instituteId = req.user.instituteName;

    const response = await axios.post(`${COPILOT_AI_URL}/recommendations`, {
      user_id: userId,
      institute_id: instituteId,
      department: req.user.department || null,
      module_id: moduleId || null,
      form_id: formId || null,
      section_id: sectionId || null,
      recent_changes: recentChanges || null
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 10000
    });

    res.json(response.data);
  } catch (err) {
    handleProxyError(err, res, "POST /recommendations");
  }
});

router.post("/analyze", authenticateToken, async (req, res) => {
  try {
    const { moduleId, formId, sectionId, recentChanges } = req.body;
    const userId = req.user.userId;
    const instituteId = req.user.instituteName;

    const response = await axios.post(`${COPILOT_AI_URL}/analyze`, {
      user_id: userId,
      institute_id: instituteId,
      department: req.user.department || null,
      module_id: moduleId || null,
      form_id: formId || null,
      section_id: sectionId || null,
      recent_changes: recentChanges || null
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 10000
    });

    res.json(response.data);
  } catch (err) {
    handleProxyError(err, res, "POST /analyze");
  }
});

router.get("/status", authenticateToken, async (req, res) => {
  try {
    const response = await axios.get(`${COPILOT_AI_URL}/status`, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 5000
    });
    res.json(response.data);
  } catch (err) {
    // Status check always returns something — don't expose internal errors
    const isOffline = err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT" || !err.response;
    res.json({
      success: isOffline ? false : true,
      status: isOffline ? "offline" : "error",
      error: isOffline ? "AI Engine is not running" : err.message,
    });
  }
});

module.exports = router;
