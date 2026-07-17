const express        = require("express");
const router         = express.Router();
const mongoose       = require("mongoose");
const { User }       = require("../models/User");
const ActivityRecord = require("../models/ActivityRecord");
const { Module }     = require("../models/Module");
const { authenticateToken, isInstituteAllowed } = require("../middleware/auth");
const cache = require("../config/cache");
const knowledge = require("../services/knowledge");

const IS_DEV = process.env.NODE_ENV !== "production";

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/records
// Fetch all ActivityRecords for the logged-in user with role-based filtering
// ─────────────────────────────────────────────────────────────────────────────
router.get("/api/records", authenticateToken, async (req, res) => {
  try {
    const userUUID = req.user.userId;
    const role = req.user.role;
    let filter = {};
    if (role === "institute_admin") {
      filter.instituteId = req.user.instituteName;
    } else if (role !== "super_admin" && role !== "university_admin" && role !== "admin") {
      filter.userUUID = userUUID;
    }

    if (req.query.moduleName) filter.moduleName = req.query.moduleName;

    const cacheKey = `records_${userUUID}_${role}_${req.query.moduleName || "all"}`;
    // Allow clients to bypass cache after write operations (save/clear)
    if (!req.query.fresh) {
      const cachedData = cache.get(cacheKey);
      if (cachedData) {
        return res.json(cachedData);
      }
    }

    const page  = parseInt(req.query.page)  || 1;
    const limit = Math.min(parseInt(req.query.limit) || 100, 10000);
    const skip  = (page - 1) * limit;

    const records = await ActivityRecord.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    cache.set(cacheKey, records, 30);
    res.json(records);
  } catch (err) {
    console.error("GET /api/records error:", err.message);
    res.status(500).json({ error: "Failed to fetch records: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /save-data
// Upserts one record per (userUUID, moduleName) pair.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/save-data", authenticateToken, async (req, res) => {
  try {
    const { userId, moduleId, data } = req.body;

    if (!userId || !moduleId || !data || typeof data !== "object") {
      return res.status(400).json({ success: false, message: "Invalid request data." });
    }

    if (req.user.userId !== userId) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    if (IS_DEV) {
      console.log("--- DEBUG: save-data ---");
      console.log("Incoming token user (Decoded user):", req.user);
      console.log("User lookup query:", { userId, _id: req.user._id });
    }
    
    // Robust lookup with field projection — only fetch what we need
    const orConditions = [{ userId }];
    if (mongoose.Types.ObjectId.isValid(userId)) {
      orConditions.push({ _id: userId });
    }
    if (req.user._id && mongoose.Types.ObjectId.isValid(req.user._id)) {
      orConditions.push({ _id: req.user._id });
    }
    const user = await User.findOne(
      { $or: orConditions },
      { userId: 1, username: 1, instituteName: 1 }
    ).lean();
    
    if (IS_DEV) console.log("Database response:", user);
    if (!user) {
      if (IS_DEV) console.log("Final API response: 404 User not found.");
      return res.status(404).json({ success: false, message: "User not found." });
    }

    if (!user.userId) {
      await User.updateOne(
        { _id: user._id },
        { $set: { userId } }
      );
      user.userId = userId;
      console.log(`Persisted missing userId for '${user.username}': ${userId}`);
    }

    const record = await ActivityRecord.findOneAndUpdate(
      { userUUID: user.userId, moduleName: moduleId },
      {
        $set: {
          userUUID:     user.userId,
          moduleName:   moduleId,
          sheetSection: moduleId,
          formFields:   data,
          owner:        user.username || "Default",
          instituteId:  user.instituteName || "",
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true, new: true }
    );

    // Invalidate records & dashboard caches for this user
    cache.invalidatePrefix(`records_${userId}`);
    cache.invalidatePrefix(`stats_${userId}`);
    cache.invalidatePrefix(`activityCounts_`);

    // ── Knowledge Engine: ingest individual field knowledge ──────────
    try {
      // Look up module field definitions for label/type metadata
      const moduleDef = await Module.findOne({ moduleId }, { fields: 1 }).lean();
      await knowledge.ingestRecord({
        recordId: record._id,
        userId: user.userId,
        moduleId,
        instituteId: user.instituteName || "",
        department: user.department || "",
        formFields: data,
        moduleFields: moduleDef?.fields || [],
        username: user.username || "",
      }, req);
    } catch (kErr) {
      // Knowledge ingestion failure should NOT block the save response
      console.error("Knowledge ingestion error (non-blocking):", kErr.message);
    }

    return res.status(201).json({
      success:  true,
      message:  "Form data saved successfully.",
      recordId: record._id,
      moduleId: record.moduleName,
    });
  } catch (err) {
    console.error("POST /save-data error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ───────────────────────────────────────────────────────────────────────────────
// GET /data/:userId
// Fetches form data specifically for pre-filling Add New Module.
// institute_admin may only access data for users within their own institute.
// ───────────────────────────────────────────────────────────────────────────────
router.get("/data/:userId", authenticateToken, async (req, res) => {
  try {
    const { userId } = req.params;
    const callerRole = req.user.role;

    // Owner access
    if (req.user.userId === userId) {
      const records = await ActivityRecord.find({ userUUID: userId }).lean();
      const modules = {};
      for (const r of records) modules[r.moduleName] = r.formFields;
      return res.json({ success: true, modules });
    }

    // super_admin: unrestricted
    if (callerRole === "super_admin") {
      const records = await ActivityRecord.find({ userUUID: userId }).lean();
      const modules = {};
      for (const r of records) modules[r.moduleName] = r.formFields;
      return res.json({ success: true, modules });
    }

    // institute_admin: only if target user belongs to same institute
    if (callerRole === "institute_admin") {
      const targetUser = await User.findOne({ userId }, { instituteName: 1 }).lean();
      if (!targetUser) return res.status(404).json({ success: false, message: "User not found." });
      if (!isInstituteAllowed(req, targetUser.instituteName)) {
        return res.status(403).json({ success: false, message: "You can only access records for users in your own institute." });
      }
      const records = await ActivityRecord.find({ userUUID: userId }).lean();
      const modules = {};
      for (const r of records) modules[r.moduleName] = r.formFields;
      return res.json({ success: true, modules });
    }

    return res.status(403).json({ success: false, message: "Unauthorized." });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /data/:idOrModuleId
// Deletes a specific activityrecord by _id or moduleName.
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/data/:idOrModuleId", authenticateToken, async (req, res) => {
  try {
    const { idOrModuleId } = req.params;
    const userUUID = req.user.userId;

    // ── Knowledge Engine: archive knowledge before deleting the record ──
    try {
      await knowledge.archiveRecord({
        recordId: idOrModuleId,
        userId: userUUID,
        instituteId: req.user.instituteName || "",
        username: req.user.username || "",
        moduleId: idOrModuleId,
      }, req);
    } catch (kErr) {
      console.error("Knowledge archive error (non-blocking):", kErr.message);
    }

    let result;
    if (/^[0-9a-fA-F]{24}$/.test(idOrModuleId) && mongoose.Types.ObjectId.isValid(idOrModuleId)) {
      const filter = req.user.role === "super_admin" ? { _id: idOrModuleId } : { _id: idOrModuleId, userUUID };
      result = await ActivityRecord.findOneAndDelete(filter);
    } else {
      result = await ActivityRecord.deleteMany({ moduleName: idOrModuleId, userUUID });
    }

    if (!result || (result.deletedCount === 0 && !result._id)) {
      return res.status(404).json({ success: false, message: "Record not found." });
    }

    // Invalidate records & dashboard caches
    cache.invalidatePrefix(`records_${userUUID}`);
    cache.invalidatePrefix(`stats_${userUUID}`);
    cache.invalidatePrefix(`activityCounts_`);

    return res.json({ success: true, message: "Record(s) archived and deleted." });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error." });
  }
});

module.exports = router;
