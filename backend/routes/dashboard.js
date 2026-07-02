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
const NodeCache             = require("node-cache");

const ACTIVITY_STORE = path.join(__dirname, "..", "activityStore.json");
const cache = new NodeCache({ stdTTL: 120 }); // Cache dashboard stats for 2 mins

/** Count total activity rows across the user's specific file in the JSON store. */
async function countActivityRecords(username) {
  try {
    if (!fs.existsSync(ACTIVITY_STORE)) return 0;
    const raw = await fs.promises.readFile(ACTIVITY_STORE, "utf-8");
    const data = JSON.parse(raw);
    if (!data[username]) return 0;
    
    let total = 0;
    for (const rows of Object.values(data[username])) {
      total += Array.isArray(rows) ? rows.length : 0;
    }
    return total;
  } catch {
    return 0;
  }
}

/** Count distinct section names in the user's file. */
async function countSections(username) {
  try {
    if (!fs.existsSync(ACTIVITY_STORE)) return 0;
    const raw = await fs.promises.readFile(ACTIVITY_STORE, "utf-8");
    const data = JSON.parse(raw);
    if (!data[username]) return 0;

    const set = new Set();
    for (const section of Object.keys(data[username])) set.add(section);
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
    const { role, username, userId } = req.user;
    
    console.log(`[Data Isolation] GET /dashboard/stats | user=${userId} (${username}) role=${role}`);

    // Cache specific to the user ID
    const cacheKey = `stats_${userId}`;
    if (cache.has(cacheKey)) {
      return res.json(cache.get(cacheKey));
    }

    if (role === "super_admin" || role === "admin" || role === "university_admin" || role === "institute_admin") {
      // Determine query scope
      const baseQuery = {};
      if (role === "institute_admin" && req.user.instituteName) {
        baseQuery.instituteName = req.user.instituteName;
      }

      // Admin sees system-wide totals or institute-specific totals
      const [totalUsers, facultyCount, studentCount, adminCount, totalDbRecords] =
        await Promise.all([
          User.countDocuments(baseQuery),
          User.countDocuments({ role: "faculty", ...baseQuery }),
          User.countDocuments({ role: "student", ...baseQuery }),
          User.countDocuments({ role: "admin", ...baseQuery }),
          ActivityRecord.countDocuments(),  // All records across all users
        ]);

      const [totalActivityRecords, totalSections] = await Promise.all([
        countActivityRecords(username),
        countSections(username),
      ]);

      const data = {
        totalUsers,
        facultyCount,
        studentCount,
        adminCount,
        totalActivityRecords,
        totalDbRecords,       // MongoDB-based record count (all users)
        totalSections,
      };
      
      cache.set(cacheKey, data);
      return res.json(data);
    }

    // Faculty / Student — ONLY their own data counts
    const [myDbRecords, totalActivityRecords, totalSections] = await Promise.all([
      ActivityRecord.countDocuments({ userId }),  // Only this user's MongoDB records
      countActivityRecords(username),
      countSections(username),
    ]);

    const data = {
      myRecords:              totalActivityRecords + myDbRecords,
      myDbRecords,            // Records in MongoDB for this user only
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
