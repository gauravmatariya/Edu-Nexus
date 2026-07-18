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
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" },
      timeout: 10000
    });

    res.json(response.data);
  } catch (err) {
    console.error("POST /api/copilot/recommendations error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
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
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" },
      timeout: 10000
    });

    res.json(response.data);
  } catch (err) {
    console.error("POST /api/copilot/analyze error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

router.get("/status", authenticateToken, async (req, res) => {
  try {
    const response = await axios.get(`${COPILOT_AI_URL}/status`, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" },
      timeout: 5000
    });
    res.json(response.data);
  } catch (err) {
    console.error("GET /api/copilot/status error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

module.exports = router;
