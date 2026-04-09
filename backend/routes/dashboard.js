/**
 * routes/dashboard.js — Role-aware dashboard statistics.
 *
 * GET /api/dashboard/stats   — returns counts appropriate to the caller's role.
 */

const router = require("express").Router();
const fs     = require("fs");
const path   = require("path");

const { User }              = require("../models/User");
const { authenticateToken } = require("../middleware/auth");
const NodeCache             = require("node-cache");

const ACTIVITY_STORE = path.join(__dirname, "..", "activityStore.json");
const cache = new NodeCache({ stdTTL: 120 }); // Cache dashboard stats for 2 mins

/** Count total activity rows across every file / section in the JSON store. */
function countActivityRecords() {
  try {
    if (!fs.existsSync(ACTIVITY_STORE)) return 0;
    const data = JSON.parse(fs.readFileSync(ACTIVITY_STORE, "utf-8"));
    let total = 0;
    for (const file of Object.values(data)) {
      for (const rows of Object.values(file)) {
        total += Array.isArray(rows) ? rows.length : 0;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

/** Count distinct section names in the store. */
function countSections() {
  try {
    if (!fs.existsSync(ACTIVITY_STORE)) return 0;
    const data = JSON.parse(fs.readFileSync(ACTIVITY_STORE, "utf-8"));
    const set = new Set();
    for (const file of Object.values(data)) {
      for (const section of Object.keys(file)) set.add(section);
    }
    return set.size;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// GET /api/dashboard/stats
// ---------------------------------------------------------------------------
router.get("/stats", authenticateToken, async (req, res) => {
  try {
    const { role } = req.user;
    
    // Use role + user id as cache key if necessary, or just role if stats are global for role
    const cacheKey = `stats_${role}`;
    if (cache.has(cacheKey)) {
      return res.json(cache.get(cacheKey));
    }

    if (role === "super_admin" || role === "admin") {
      const [totalUsers, facultyCount, studentCount, adminCount] =
        await Promise.all([
          User.countDocuments().lean(),
          User.countDocuments({ role: "faculty" }).lean(),
          User.countDocuments({ role: "student" }).lean(),
          User.countDocuments({ role: "admin" }).lean(),
        ]);

      const data = {
        totalUsers,
        facultyCount,
        studentCount,
        adminCount,
        totalActivityRecords: countActivityRecords(),
        totalSections: countSections(),
      };
      
      cache.set(cacheKey, data);
      return res.json(data);
    }

    // Faculty / Student — lighter stats
    const totalActivityRecords = countActivityRecords();
    const totalSections        = countSections();
    const studentCount         = await User.countDocuments({ role: "student" }).lean();

    const data = {
      myRecords:              totalActivityRecords,
      myStudents:             studentCount,
      mySections:             totalSections,
      myStudentRecords:       totalActivityRecords,
      totalAvailableSections: totalSections,
    };
    
    cache.set(cacheKey, data);
    res.json(data);
  } catch (err) {
    console.error("Dashboard stats error:", err.message);
    res.status(500).json({ error: "Failed to fetch dashboard stats" });
  }
});

module.exports = router;
