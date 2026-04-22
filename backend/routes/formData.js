/**
 * routes/formData.js
 *
 * The single source of truth for dynamic form data management.
 *
 * Collections:
 *   users           — identity lookup only
 *   modules         — form structure only (never written here)
 *   activityrecords — ALL submitted form data lives here
 *
 * API:
 *   POST   /save-data        → upsert a form submission (1 record per user per module)
 *   GET    /api/records      → fetch all records for the logged-in user (latest first)
 *   DELETE /api/records/:id  → delete a specific record by MongoDB _id
 */

const express        = require("express");
const router         = express.Router();
const mongoose       = require("mongoose");
const { User }       = require("../models/User");
const ActivityRecord = require("../models/ActivityRecord");
const { authenticateToken } = require("../middleware/auth");
const { cache: recordsCache } = require("./records");

// ─────────────────────────────────────────────────────────────────────────────
// POST /save-data
//
// Body: { userId, moduleId, data }
//   userId  — the JWT UUID string (must match the logged-in user)
//   moduleId — the module name (e.g. "Research Grant")
//   data    — the submitted form values as a plain object
//
// Upserts one record per (userUUID, moduleName) pair.
// Flushes the records cache so GET /api/records returns fresh data immediately.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/save-data", authenticateToken, async (req, res) => {
  try {
    const { userId, moduleId, data } = req.body;

    // ── Validate ────────────────────────────────────────────────────────────
    if (!userId)                        return res.status(400).json({ success: false, message: "userId is required." });
    if (!moduleId)                      return res.status(400).json({ success: false, message: "moduleId is required." });
    if (!data || typeof data !== "object") return res.status(400).json({ success: false, message: "data must be a non-empty object." });

    // ── Security: body userId must match the JWT ─────────────────────────────
    if (req.user.userId !== userId) {
      return res.status(403).json({ success: false, message: "Unauthorized: userId does not match your session." });
    }

    // ── Verify user exists ───────────────────────────────────────────────────
    const user = await User.findOne({ userId }).lean();
    if (!user) {
      console.error(`POST /save-data — User not found: userId=${userId}`);
      return res.status(404).json({ success: false, message: "User not found." });
    }

    console.log(`POST /save-data | user=${user.username} | moduleId=${moduleId}`);

    // ── Upsert into activityrecords ──────────────────────────────────────────
    const record = await ActivityRecord.findOneAndUpdate(
      { userUUID: userId, moduleName: moduleId },
      {
        $set: {
          userUUID:     userId,
          moduleName:   moduleId,
          sheetSection: moduleId,
          formFields:   data,
          owner:        user.username || "Default",
          instituteName: user.instituteName || "",
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true, new: true }
    );

    // Flush cache so GET /api/records sees this immediately
    if (recordsCache) recordsCache.flushAll();

    console.log(`✅ activityrecord saved: _id=${record._id} userId=${userId} moduleId=${moduleId}`);

    return res.status(201).json({
      success:  true,
      message:  "Form data saved successfully.",
      recordId: record._id,
      moduleId: record.moduleName,
      savedAt:  record.updatedAt || record.createdAt,
    });

  } catch (err) {
    console.error("POST /save-data error:", err.message);
    return res.status(500).json({ success: false, message: "Server error while saving data." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /form-records/:userId    (alias for /api/records — avoids route collision)
//
// Returns all activityrecords for the given user, sorted by createdAt desc.
// Response shape:
//   { success, userId, count, records: [{ _id, userId, moduleId, data, createdAt, updatedAt }] }
// ─────────────────────────────────────────────────────────────────────────────
router.get("/form-records/:userId", authenticateToken, async (req, res) => {
  try {
    const { userId } = req.params;

    if (req.user.userId !== userId && req.user.role !== "super_admin") {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    const user = await User.findOne({ userId }, { username: 1 }).lean();
    if (!user) return res.status(404).json({ success: false, message: "User not found." });

    const records = await ActivityRecord.find({ userUUID: userId })
      .sort({ createdAt: -1 })
      .lean();

    console.log(`GET /form-records/${userId} → ${records.length} record(s)`);

    const shaped = records.map((r) => ({
      _id:       r._id,
      userId:    r.userUUID,
      moduleId:  r.moduleName,
      data:      r.formFields,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));

    return res.json({ success: true, userId, count: shaped.length, records: shaped });

  } catch (err) {
    console.error("GET /form-records error:", err.message);
    return res.status(500).json({ success: false, message: "Server error while fetching data." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /data/:userId
//
// Fetches the latest form data specifically for "Add New Module" pre-filling
// and structure that ModuleManager expects.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/data/:userId", authenticateToken, async (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.userId !== userId && req.user.role !== "super_admin") {
      return res.status(403).json({ success: false, message: "Unauthorized data access." });
    }
    const records = await ActivityRecord.find({ userUUID: userId }).lean();
    const modules = {};
    for (const r of records) {
      modules[r.moduleName] = r.formFields;
    }
    res.json({ success: true, modules });
  } catch (err) {
    console.error("Fetch data error:", err);
    res.status(500).json({ success: false, message: "Server error while fetching data." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /data/:id
//
// Deletes a specific activityrecord by its MongoDB _id.
// Only the owner (or super_admin) can delete their own record.
// Flushes the records cache so GET /api/records reflects the deletion.
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/data/:idOrModuleId", authenticateToken, async (req, res) => {
  try {
    const { idOrModuleId } = req.params;
    const userUUID = req.user.userId;

    let filter;
    // Fast check for 24-character hex ObjectId
    if (/^[0-9a-fA-F]{24}$/.test(idOrModuleId) && mongoose.Types.ObjectId.isValid(idOrModuleId)) {
      filter = req.user.role === "super_admin"
        ? { _id: idOrModuleId }
        : { _id: idOrModuleId, userUUID };
    } else {
      // Treat as moduleId
      filter = { moduleName: idOrModuleId, userUUID };
    }

    const deleted = await ActivityRecord.findOneAndDelete(filter);
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Record not found or you don't have permission." });
    }

    // Flush cache
    if (recordsCache) recordsCache.flushAll();

    console.log(`🗑️ activityrecord deleted: idOrModuleId=${idOrModuleId} by userUUID=${userUUID}`);
    return res.json({ success: true, message: "Record deleted successfully.", deletedId: idOrModuleId });

  } catch (err) {
    console.error("DELETE /data error:", err.message);
    return res.status(500).json({ success: false, message: "Server error while deleting record." });
  }
});

module.exports = router;
