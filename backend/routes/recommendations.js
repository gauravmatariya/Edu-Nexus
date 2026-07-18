/**
 * routes/recommendations.js — Smart recommendation engine.
 *
 * GET /api/recommendations — Returns context-aware recommendations:
 *  - Frequently used modules/templates
 *  - Pending/outdated records
 *  - Missing documents
 *  - Commonly completed forms for the user's role
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");
const cache = require("../config/cache");

const AssignedModule  = require("../models/AssignedModule");
const ModuleTemplate  = require("../models/ModuleTemplate");
const Module          = require("../models/Module");
const AuditLog        = require("../models/AuditLog");

router.get("/", authenticateToken, async (req, res) => {
  try {
    const { userId, role } = req.user;
    const instituteId = req.user.instituteName || "";

    const cacheKey = `recommendations_${userId}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, recommendations: cached });

    const recommendations = [];

    // 1. Frequently used modules — based on assigned module completions
    const completedModules = await AssignedModule.aggregate([
      { $match: { status: "submitted", ...(instituteId ? { instituteId } : {}) } },
      { $group: { _id: "$moduleId", count: { $sum: 1 }, name: { $first: "$moduleName" }, icon: { $first: "$moduleIcon" } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]);

    if (completedModules.length > 0) {
      recommendations.push({
        id: "popular_modules",
        category: "popular",
        icon: "🔥",
        title: "Most Used Modules",
        items: completedModules.map(m => ({
          name: m.name || m._id,
          icon: m.icon || "📋",
          count: m.count,
        })),
      });
    }

    // 2. Available templates
    const templates = await ModuleTemplate.find(
      instituteId ? { instituteId } : {}
    ).select("originalName moduleId createdAt").sort({ createdAt: -1 }).limit(5).lean();

    if (templates.length > 0) {
      recommendations.push({
        id: "recent_templates",
        category: "templates",
        icon: "📄",
        title: "Recent Templates",
        items: templates.map(t => ({
          name: t.originalName || t.moduleId,
          date: t.createdAt,
        })),
      });
    }

    // 3. Modules available for this role
    const roleModules = await Module.find({
      roleAccess: { $in: [role] },
    }).select("name icon").limit(10).lean();

    if (roleModules.length > 0) {
      recommendations.push({
        id: "available_modules",
        category: "modules",
        icon: "📦",
        title: "Available for You",
        items: roleModules.map(m => ({
          name: m.name,
          icon: m.icon || "📋",
        })),
      });
    }

    // 4. Recent exports (from audit log)
    const recentExports = await AuditLog.find({
      userId,
      action: "export",
    }).sort({ createdAt: -1 }).limit(5).lean();

    if (recentExports.length > 0) {
      recommendations.push({
        id: "recent_exports",
        category: "exports",
        icon: "📤",
        title: "Recent Exports",
        items: recentExports.map(e => ({
          name: e.description || "Export",
          date: e.createdAt,
        })),
      });
    }

    cache.set(cacheKey, recommendations, 300); // 5 min cache
    res.json({ success: true, recommendations });
  } catch (err) {
    console.error("GET /api/recommendations error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
