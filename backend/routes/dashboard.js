/**
 * routes/dashboard.js — Role-aware dashboard statistics.
 *
 * GET /api/dashboard/stats   — returns counts appropriate to the caller's role.
 */

const router = require("express").Router();
const fs     = require("fs");
const path   = require("path");

const { User }              = require("../models/User");
const ActivityRecord        = require("../models/ActivityRecord");
const { authenticateToken } = require("../middleware/auth");
const cache                 = require("../config/cache");

const ACTIVITY_STORE = path.join(__dirname, "..", "activityStore.json");

/**
 * Read activityStore.json ONCE, parse ONCE, and return both counts.
 * Cached for 120s (same TTL as dashboard stats).
 */
async function getActivityCounts(username) {
  const cacheKey = `activityCounts_${username}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  let recordCount = 0;
  let sectionCount = 0;

  try {
    if (fs.existsSync(ACTIVITY_STORE)) {
      const raw = await fs.promises.readFile(ACTIVITY_STORE, "utf-8");
      const data = JSON.parse(raw);
      const userData = data[username];

      if (userData) {
        const sections = Object.keys(userData);
        sectionCount = sections.length;
        for (const rows of Object.values(userData)) {
          recordCount += Array.isArray(rows) ? rows.length : 0;
        }
      }
    }
  } catch {
    // File missing or corrupt — return zeros
  }

  const result = { recordCount, sectionCount };
  cache.set(cacheKey, result, 120);
  return result;
}

// ---------------------------------------------------------------------------
// GET /api/dashboard/stats
// ---------------------------------------------------------------------------
router.get("/stats", authenticateToken, async (req, res) => {
  try {
    const { role, username, userId } = req.user;

    // Cache specific to the user ID
    const cacheKey = `stats_${userId}`;
    const cachedStats = cache.get(cacheKey);
    if (cachedStats) {
      return res.json(cachedStats);
    }

    if (role === "super_admin" || role === "admin" || role === "university_admin" || role === "institute_admin") {
      // Determine query scope
      const baseQuery = {};
      if (role === "institute_admin" && req.user.instituteName) {
        baseQuery.instituteName = req.user.instituteName;
      }

      // Run ALL queries in parallel — DB counts + file I/O
      const [totalUsers, facultyCount, studentCount, adminCount, totalDbRecords, activityCounts] =
        await Promise.all([
          User.countDocuments(baseQuery),
          User.countDocuments({ role: "faculty", ...baseQuery }),
          User.countDocuments({ role: "student", ...baseQuery }),
          User.countDocuments({ role: "admin", ...baseQuery }),
          // Scope ActivityRecord count to institute for institute_admin
          ActivityRecord.countDocuments(
            role === "institute_admin" && req.user.instituteName
              ? { instituteId: req.user.instituteName }
              : {}
          ),
          getActivityCounts(username),
        ]);

      const data = {
        totalUsers,
        facultyCount,
        studentCount,
        adminCount,
        totalActivityRecords: activityCounts.recordCount,
        totalDbRecords,
        totalSections:        activityCounts.sectionCount,
      };
      
      cache.set(cacheKey, data, 120);
      return res.json(data);
    }

    // Faculty / Student — ONLY their own data counts
    const [myDbRecords, activityCounts] = await Promise.all([
      ActivityRecord.countDocuments({ userId }),
      getActivityCounts(username),
    ]);

    const data = {
      myRecords:              activityCounts.recordCount + myDbRecords,
      myDbRecords,
      mySections:             activityCounts.sectionCount,
      myStudentRecords:       activityCounts.recordCount,
      totalAvailableSections: activityCounts.sectionCount,
    };
    
    cache.set(cacheKey, data, 120);
    res.json(data);
  } catch (err) {
    console.error("Dashboard stats error:", err.message);
    res.status(500).json({ error: "Failed to fetch dashboard stats" });
  }
});

module.exports = router;
