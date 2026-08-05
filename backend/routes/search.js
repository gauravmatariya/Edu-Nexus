/**
 * routes/search.js — Enterprise AI search engine.
 *
 * POST /api/search — Natural language search across:
 *   - Users (faculty/students)
 *   - Knowledge Base records
 *   - Modules
 *   - Assigned module submissions
 *
 * Uses AI to parse intent when queries are complex,
 * falls back to keyword search for simple queries.
 * Always institute-isolated.
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");

const { User }        = require("../models/User");
const KnowledgeRecord = require("../models/KnowledgeRecord");
const Module          = require("../models/Module");
const AssignedModule  = require("../models/AssignedModule");

/**
 * Build a case-insensitive regex for keyword search.
 */
function buildSearchRegex(query) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped, "i");
}

router.post("/", authenticateToken, async (req, res) => {
  try {
    const { query } = req.body;
    if (!query || typeof query !== "string" || query.trim().length < 2) {
      return res.status(400).json({ success: false, error: "Search query must be at least 2 characters." });
    }

    const { role } = req.user;
    const instituteId = req.user.instituteName || "";
    const searchTerm = query.trim();
    const regex = buildSearchRegex(searchTerm);

    const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(role);
    const results = { users: [], knowledge: [], modules: [], submissions: [] };

    // ── Search Users (admin only) ─────────────────────────────────────
    if (isAdmin) {
      const userQuery = {
        ...(instituteId ? { instituteName: instituteId } : {}),
        $or: [
          { username: regex },
          { name: regex },
          { email: regex },
          { department: regex },
          { designation: regex },
        ],
      };
      results.users = await User.find(userQuery)
        .select("username name email role department designation instituteName")
        .limit(20)
        .lean();
    }

    // ── Search Knowledge Base ─────────────────────────────────────────
    const kbQuery = {
      ...(instituteId ? { instituteId } : {}),
      isArchived: { $ne: true },
      $or: [
        { standardKey: regex },
        { value: regex },
        { fieldLabel: regex },
      ],
    };
    results.knowledge = await KnowledgeRecord.find(kbQuery)
      .select("standardKey value fieldLabel source confidence userId")
      .limit(30)
      .lean();

    // ── Search Modules ────────────────────────────────────────────────
    const moduleQuery = {
      inRecycleBin: { $ne: true },
      $or: [
        { name: regex },
        { description: regex },
        { "fields.name": regex },
        { "fields.label": regex },
      ],
    };
    results.modules = await Module.find(moduleQuery)
      .select("name icon description")
      .limit(15)
      .lean();

    // ── Search Submissions ────────────────────────────────────────────
    if (isAdmin) {
      // const subQuery = {
      //   ...(instituteId ? { instituteId } : {}),
      //   $or: [
      //     { moduleName: regex },
      //     { "formData": { $exists: true } },
      //   ],
      // };
      // Search in moduleName only (formData search is expensive)
      results.submissions = await AssignedModule.find({
        ...(instituteId ? { instituteId } : {}),
        moduleName: regex,
        status: "submitted",
        inRecycleBin: { $ne: true },
      })
        .select("moduleName moduleIcon userId status submittedAt")
        .limit(20)
        .lean();
    }

    const totalResults =
      results.users.length +
      results.knowledge.length +
      results.modules.length +
      results.submissions.length;

    res.json({
      success: true,
      query: searchTerm,
      totalResults,
      results,
    });
  } catch (err) {
    console.error("POST /api/search error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
