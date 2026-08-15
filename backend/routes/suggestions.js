/**
 * routes/suggestions.js — AI Suggestions Proxy
 *
 * GET  /api/suggestions  — Returns AI-powered suggestions by proxying to the
 *                          Python AI backend copilot/recommendations endpoint.
 *                          Falls back gracefully if the AI backend is unavailable.
 */

const express = require("express");
const axios   = require("axios");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");

const COPILOT_AI_URL = process.env.COPILOT_AI_URL || "http://127.0.0.1:8000/api/v1/copilot";

// ── GET /api/suggestions ─────────────────────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const userId      = req.user.userId;
    const instituteId = req.user.instituteName;

    const response = await axios.post(
      `${COPILOT_AI_URL}/recommendations`,
      {
        user_id:      userId,
        institute_id: instituteId,
        department:   req.user.department || null,
        module_id:    null,
        form_id:      null,
        section_id:   null,
      },
      {
        headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
        timeout: 8000,
      }
    );

    const recs = response.data?.recommendations || [];
    // Map to a simple suggestions shape the frontend expects
    const suggestions = recs.map((r) => ({
      id:          r.recommendation_id || String(Math.random()),
      title:       r.category || "Suggestion",
      description: r.description || "",
      priority:    r.priority || "Medium",
      action:      r.suggested_action || null,
      confidence:  r.confidence || 0,
    }));

    return res.json({ success: true, suggestions });
  } catch (err) {
    // If AI backend is down, return empty list (not an error) so the UI doesn't crash
    const isOffline = !err.response || err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT";
    if (isOffline) {
      return res.json({ success: true, suggestions: [] });
    }

    console.error("[suggestions] Proxy error:", err.response?.data || err.message);
    return res.status(500).json({
      success:     false,
      suggestions: [],
      error:       "Failed to fetch suggestions from AI engine.",
    });
  }
});

module.exports = router;
