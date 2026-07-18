/**
 * routes/suggestions.js — Proactive AI suggestion endpoints.
 *
 * GET /api/suggestions — Returns personalized suggestions for the authenticated user.
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { getUserSuggestions } = require("../services/suggestionService");

router.get("/", authenticateToken, async (req, res) => {
  try {
    const { userId, role } = req.user;
    const instituteId = req.user.instituteName || "";
    const suggestions = await getUserSuggestions(userId, instituteId, role);
    res.json({ success: true, suggestions });
  } catch (err) {
    console.error("GET /api/suggestions error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
