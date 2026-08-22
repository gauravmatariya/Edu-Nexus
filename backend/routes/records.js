/**
 * routes/records.js — Enterprise Data Collection API (Phase 4)
 *
 * Endpoints:
 *   GET    /api/records                    — paginated record list with facets
 *   POST   /save-data                      — autosave / create draft
 *   PUT    /api/records/:id/validate       — real-time validation (no state change)
 *   POST   /submit                         — Draft → Under Review
 *   POST   /approve                        — Under Review → Approved  (admin)
 *   POST   /reject                         — Under Review → Rejected  (admin)
 *   POST   /api/records/:id/resubmit       — Rejected → Under Review
 *   POST   /api/records/:id/publish        — Approved → Published     (admin)
 *   POST   /api/records/:id/archive        — * → Archived             (admin)
 *   GET    /audit/:recordId                — full audit trail
 *   GET    /api/records/:id/history        — RevisionHistory for a record
 *   GET    /data/:userId                   — pre-fill data for Add New Module
 *   DELETE /data/:idOrModuleId             — archive + delete record
 *
 * All status transitions go through recordLifecycle.transition() — never inline.
 */

const express            = require("express");
const router             = express.Router();
const mongoose           = require("mongoose");
const { User }           = require("../models/User");
const ActivityRecord     = require("../models/ActivityRecord");
const { Module }         = require("../models/Module");
const AuditLog           = require("../models/AuditLog");
const RevisionHistory    = require("../models/RevisionHistory");
const { authenticateToken, isInstituteAllowed } = require("../middleware/auth");
const cache              = require("../config/cache");
const knowledge          = require("../services/knowledge");
const recordLifecycle    = require("../services/recordLifecycle");
const { validateRecord } = require("../services/validationEngine");
const crypto             = require("crypto");
const { checkDuplicate } = require("../services/duplicateDetector");
const CollectionBin      = require("../models/CollectionBin");

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/records — Paginated record list with filters and facets
// ─────────────────────────────────────────────────────────────────────────────
router.get("/api/records", authenticateToken, async (req, res) => {
  try {
    const { role, userId: actorUserId, instituteName } = req.user;

    // ── Build access filter ────────────────────────────────────────────────
    let accessFilter = { 
      inRecycleBin: { $ne: true },
      status: { $nin: ["Archived", "Deprecated", "Superseded"] }
    };
    if (role === "institute_admin") {
      accessFilter.instituteId = instituteName;
    } else if (role !== "super_admin" && role !== "university_admin" && role !== "admin") {
      accessFilter.userUUID = actorUserId;
    }

    // ── Query params ───────────────────────────────────────────────────────
    const {
      moduleId, moduleName, status, search,
      dateFrom, dateTo,
      page  = 1,
      limit = 50,
      sortBy = "createdAt",
      sortDir = "desc",
    } = req.query;

    const filter = { ...accessFilter };
    if (moduleId)    filter.$or = [{ moduleId }, { moduleName: moduleId }];
    if (moduleName && !moduleId) filter.moduleName = moduleName;
    if (status)      filter.status = status;
    if (dateFrom || dateTo) {
      filter.createdAt = {};
      if (dateFrom) filter.createdAt.$gte = new Date(dateFrom);
      if (dateTo)   filter.createdAt.$lte = new Date(dateTo);
    }
    if (search) {
      filter.$text = { $search: search };
    }

    const skip    = (parseInt(page, 10) - 1) * Math.min(parseInt(limit, 10), 500);
    const lim     = Math.min(parseInt(limit, 10), 500);
    const sort    = { [sortBy]: sortDir === "asc" ? 1 : -1 };

    // ── Check cache ────────────────────────────────────────────────────────
    const cacheKey = `records_${actorUserId}_${role}_${JSON.stringify(filter)}_p${page}_l${lim}`;
    if (!req.query.fresh) {
      const cached = cache.get(cacheKey);
      if (cached) return res.json(cached);
    }

    // ── Fetch records + total count ────────────────────────────────────────
    const [records, total] = await Promise.all([
      ActivityRecord.find(filter, { draftPayload: 0 }) // never leak draftPayload on list
        .sort(sort).skip(skip).limit(lim).lean(),
      ActivityRecord.countDocuments(filter),
    ]);

    // ── Status facets — cached separately with longer TTL (not critical to be real-time) ─
    const facetCacheKey = `records_facets_${actorUserId}_${role}`;
    let statusCounts = cache.get(facetCacheKey);
    if (!statusCounts || req.query.fresh) {
      const statusAgg = await ActivityRecord.aggregate([
        { $match: accessFilter },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]);
      statusCounts = {};
      statusAgg.forEach(r => { statusCounts[r._id] = r.count; });
      cache.set(facetCacheKey, statusCounts, 60); // 60s TTL — facets are non-critical
    }

    const response = {
      data:         records,
      total,
      page:         parseInt(page, 10),
      limit:        lim,
      hasMore:      skip + records.length < total,
      facets: { statusCounts },
    };

    cache.set(cacheKey, response, 30); // 30s TTL — increased from 10s
    return res.json(response);
  } catch (err) {
    console.error("GET /api/records error:", err.message);
    return res.status(500).json({ error: "Failed to fetch records: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /save-data — Autosave / create draft
// ─────────────────────────────────────────────────────────────────────────────
router.post("/save-data", authenticateToken, async (req, res) => {
  try {
    const { userId, moduleId, moduleName, data, recordId, autosave = false } = req.body;

    if (!userId || !moduleId || !data || typeof data !== "object") {
      return res.status(400).json({ success: false, message: "Invalid request data." });
    }
    if (req.user.userId !== userId) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    // Resolve module definition for FK linkage
    let queryConditions = [{ moduleId: moduleId }];
    if (mongoose.Types.ObjectId.isValid(moduleId)) {
      queryConditions.push({ _id: moduleId });
    }
    
    let moduleDef = await Module.findOne(
      { $or: queryConditions },
      { moduleId: 1, name: 1, fields: 1 }
    ).lean();
    
    if (!moduleDef) {
      moduleDef = await Module.findOne(
        { name: moduleName || moduleId },
        { moduleId: 1, name: 1, fields: 1 }
      ).lean();
    }

    const resolvedModuleId = moduleDef?.moduleId || moduleId;
    const resolvedModuleName = moduleName || moduleDef?.name || moduleId;

    // Robust user lookup
    const orConditions = [{ userId }];
    if (mongoose.Types.ObjectId.isValid(userId)) orConditions.push({ _id: userId });
    if (req.user._id && mongoose.Types.ObjectId.isValid(req.user._id)) orConditions.push({ _id: req.user._id });
    const user = await User.findOne({ $or: orConditions }, { userId: 1, username: 1, instituteName: 1 }).lean();

    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    if (!user.userId) {
      await User.updateOne({ _id: user._id }, { $set: { userId } });
      user.userId = userId;
    }

    let record;

    if (recordId) {
      // ── Update existing draft (autosave) ──────────────────────────────────
      record = await ActivityRecord.findById(recordId);
      if (!record) return res.status(404).json({ success: false, message: "Record not found." });
      if (record.userUUID !== user.userId) return res.status(403).json({ success: false, message: "Unauthorized." });

      // Only allow saving to Draft or Rejected (not submitted/approved records)
      if (!["Draft", "Rejected"].includes(record.status)) {
        return res.status(409).json({
          success: false,
          message: `Cannot save data to a record with status '${record.status}'.`,
        });
      }

      record.formFields      = data;
      record.draftPayload    = data; // always keep the latest autosave snapshot
      record.lastAutosavedAt = new Date();
      record.version         = (record.version || 1) + 1;
      await record.save();
    } else {
      // ── Create new Draft ─────────────────────────────────────────────────
      record = await ActivityRecord.create({
        userUUID:     user.userId,
        moduleId:     resolvedModuleId,
        moduleName:   resolvedModuleName,
        sheetSection: resolvedModuleName,
        formFields:   data,
        draftPayload: data,
        lastAutosavedAt: new Date(),
        owner:        user.username || "Default",
        instituteId:  user.instituteName || "",
        status:       "Draft",
        version:      1,
        workflowHistory: [{
          status:    "Draft",
          timestamp: new Date(),
          userId:    user._id,
          comments:  "Initial creation",
        }],
      });
    }

    // Invalidate caches
    cache.invalidatePrefix(`records_${userId}`);
    cache.invalidatePrefix(`stats_${userId}`);
    cache.invalidatePrefix(`activityCounts_`);

    // RevisionHistory write (non-blocking, sampled — only on non-autosave saves)
    if (!autosave) {
      setImmediate(async () => {
        try {
          const snapshot = { moduleId: resolvedModuleId, formFields: data, version: record.version };
          await RevisionHistory.create({
            entityId:    String(record._id),
            entityType:  "ActivityRecord",
            snapshot,
            version:     record.version,
            modifiedBy:  user.userId,
            reason:      recordId ? "Draft updated" : "Draft created",
            hash:        crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex").substring(0, 32),
            instituteId: user.instituteName || "",
          });
        } catch (e) {
          console.error("[save-data] RevisionHistory error:", e.message);
        }
      });
    }

    // Knowledge ingestion (non-blocking)
    if (!autosave) {
      setImmediate(async () => {
        try {
          // For super_admin, instituteName is empty — fall back to the submitted
          // instituteId from the request body so their data still enters the knowledge base.
          const ingestInstituteId = user.instituteName || req.body?.instituteId || "";
          await knowledge.ingestRecord({
            recordId:     record._id,
            userId:       user.userId,
            moduleId:     resolvedModuleId,
            instituteId:  ingestInstituteId,
            formFields:   data,
            moduleFields: moduleDef?.fields || [],
            username:     user.username || "",
          }, req);
        } catch (kErr) {
          console.error("Knowledge ingestion error (non-blocking):", kErr.message);
        }
      });
    }

    return res.status(201).json({
      success:  true,
      message:  "Form data saved successfully.",
      recordId: record._id,
      moduleId: resolvedModuleId,
    });
  } catch (err) {
    console.error("POST /save-data error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/records/:id/validate — Real-time validation (no state change)
// ─────────────────────────────────────────────────────────────────────────────
router.put("/api/records/:id/validate", authenticateToken, async (req, res) => {
  try {
    const record = await ActivityRecord.findById(req.params.id).lean();
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    if (record.userUUID !== req.user.userId && !["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    const moduleDef = await Module.findOne(
      { $or: [{ moduleId: record.moduleId || record.moduleName }, { name: record.moduleName }] },
      { fields: 1 }
    ).lean();

    const formValues = req.body.formValues || record.formFields || {};
    const result     = validateRecord(moduleDef?.fields || [], formValues);

    // Persist validation state (non-blocking)
    setImmediate(async () => {
      try {
        await ActivityRecord.updateOne(
          { _id: record._id },
          { $set: { "validationState.isValid": result.isValid, "validationState.errors": result.errors, "validationState.lastValidated": new Date() } }
        );
      } catch (_) {
        // Ignore non-critical background validation state update errors
      }
    });

    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /submit — Draft → Under Review
// ─────────────────────────────────────────────────────────────────────────────
router.post("/submit", authenticateToken, async (req, res) => {
  try {
    const { recordId } = req.body;
    if (!recordId) return res.status(400).json({ success: false, message: "Record ID required." });

    const record = await ActivityRecord.findById(recordId);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    if (record.userUUID !== req.user.userId && !["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    // Backend validation before allowing submission
    const moduleDef = await Module.findOne(
      { $or: [{ moduleId: record.moduleId || record.moduleName }, { name: record.moduleName }] },
      { fields: 1 }
    ).lean();

    const validation = validateRecord(moduleDef?.fields || [], record.formFields || {});

    // Persist validation state regardless of outcome
    record.validationState = {
      isValid:       validation.isValid,
      errors:        validation.errors,
      lastValidated: new Date(),
    };

    if (!validation.isValid) {
      await record.save();

      // Audit validation failure (non-blocking)
      setImmediate(async () => {
        try {
          await AuditLog.create({
            userId:      req.user.userId,
            instituteId: req.user.instituteName || "",
            username:    req.user.username,
            role:        req.user.role,
            action:      "validation_failed",
            description: `Validation failed for record ${record._id} (${record.moduleName})`,
            metadata:    { recordId: String(record._id), errors: validation.errors },
            success:     false,
          });
        } catch (_) {
          // Ignore non-critical background log save errors
        }
      });

      return res.status(400).json({
        success: false,
        message: "Validation failed. Please correct the errors before submitting.",
        errors:  validation.errors,
        warnings: validation.warnings,
      });
    }

    // Use recordLifecycle to perform the transition
    await recordLifecycle.transition({
      record,
      newStatus: "Under Review",
      actor:     req.user,
      comments:  "Submitted for review",
    });

    // Invalidate caches
    cache.invalidatePrefix(`records_${req.user.userId}`);

    return res.json({
      success:  true,
      message:  "Record submitted for review.",
      recordId: record._id,
      warnings: validation.warnings,
    });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    console.error("POST /submit error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /approve — Under Review → Approved (admin only)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/approve", authenticateToken, async (req, res) => {
  try {
    if (!["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized. Admin only." });
    }

    const { recordId, comments } = req.body;
    if (!recordId) return res.status(400).json({ success: false, message: "Record ID required." });

    const record = await ActivityRecord.findById(recordId);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    await recordLifecycle.transition({
      record,
      newStatus: "Approved",
      actor:     req.user,
      comments:  comments || "Approved by admin",
    });

    cache.invalidatePrefix(`records_`);

    return res.json({ success: true, message: "Record approved.", recordId: record._id });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    console.error("POST /approve error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /reject — Under Review → Rejected (admin only)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/reject", authenticateToken, async (req, res) => {
  try {
    if (!["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized. Admin only." });
    }

    const { recordId, comments } = req.body;
    if (!recordId) return res.status(400).json({ success: false, message: "Record ID required." });
    if (!comments?.trim()) return res.status(400).json({ success: false, message: "Rejection reason is required." });

    const record = await ActivityRecord.findById(recordId);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    await recordLifecycle.transition({
      record,
      newStatus: "Rejected",
      actor:     req.user,
      comments,
    });

    cache.invalidatePrefix(`records_`);

    return res.json({ success: true, message: "Record rejected.", recordId: record._id });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    console.error("POST /reject error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/records/:id/resubmit — Rejected → Under Review
// ─────────────────────────────────────────────────────────────────────────────
router.post("/api/records/:id/resubmit", authenticateToken, async (req, res) => {
  try {
    const record = await ActivityRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    if (record.userUUID !== req.user.userId && !["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    // Re-validate before allowing resubmission
    const moduleDef = await Module.findOne(
      { $or: [{ moduleId: record.moduleId || record.moduleName }, { name: record.moduleName }] },
      { fields: 1 }
    ).lean();

    const validation = validateRecord(moduleDef?.fields || [], record.formFields || {});
    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        message: "Please correct validation errors before resubmitting.",
        errors:  validation.errors,
      });
    }

    await recordLifecycle.transition({
      record,
      newStatus: "Under Review",
      actor:     req.user,
      comments:  req.body.comments || "Resubmitted after revision",
    });

    cache.invalidatePrefix(`records_${req.user.userId}`);
    return res.json({ success: true, message: "Record resubmitted for review.", recordId: record._id });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/records/:id/publish — Approved → Published (admin)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/api/records/:id/publish", authenticateToken, async (req, res) => {
  try {
    if (!["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized. Admin only." });
    }
    const record = await ActivityRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    await recordLifecycle.transition({
      record,
      newStatus: "Published",
      actor:     req.user,
      comments:  req.body.comments || "Published to institutional repository",
    });

    cache.invalidatePrefix(`records_`);
    return res.json({ success: true, message: "Record published.", recordId: record._id });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/records/:id/archive — * → Archived (admin)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/api/records/:id/archive", authenticateToken, async (req, res) => {
  try {
    if (!["institute_admin", "super_admin", "admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Unauthorized. Admin only." });
    }
    const record = await ActivityRecord.findById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    await recordLifecycle.transition({
      record,
      newStatus: "Archived",
      actor:     req.user,
      comments:  req.body.comments || "Archived by admin",
    });

    cache.invalidatePrefix(`records_`);
    return res.json({ success: true, message: "Record archived.", recordId: record._id });
  } catch (err) {
    if (err.code === "INVALID_TRANSITION") return res.status(400).json({ success: false, message: err.message });
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /audit/:recordId — Full audit trail for a record
// ─────────────────────────────────────────────────────────────────────────────
router.get("/audit/:recordId", authenticateToken, async (req, res) => {
  try {
    const { recordId } = req.params;
    let auditLogs = [];
    if (mongoose.Types.ObjectId.isValid(recordId)) {
      auditLogs = await AuditLog.find({ "metadata.recordId": recordId })
        .sort({ createdAt: -1 }).lean();
    }
    const record = await ActivityRecord.findById(recordId, { workflowHistory: 1, status: 1, moduleName: 1 }).lean();
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    return res.json({
      success: true,
      logs: auditLogs,
      workflowHistory: record.workflowHistory || [],
      currentStatus: record.status,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/records/:id/history — RevisionHistory for a record
// ─────────────────────────────────────────────────────────────────────────────
router.get("/api/records/:id/history", authenticateToken, async (req, res) => {
  try {
    const record = await ActivityRecord.findById(req.params.id, { userUUID: 1, instituteId: 1 }).lean();
    if (!record) return res.status(404).json({ success: false, message: "Record not found." });

    const isOwner = record.userUUID === req.user.userId;
    const isAdmin = ["institute_admin", "super_admin", "admin"].includes(req.user.role);
    if (!isOwner && !isAdmin) return res.status(403).json({ success: false, message: "Unauthorized." });

    const history = await RevisionHistory.find({ entityId: req.params.id, entityType: "ActivityRecord" })
      .sort({ version: -1 }).lean();

    return res.json({ success: true, history });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /data/:userId — Pre-fill data for Add New Module form
// ─────────────────────────────────────────────────────────────────────────────
router.get("/data/:userId", authenticateToken, async (req, res) => {
  try {
    const { userId } = req.params;
    const callerRole = req.user.role;

    const isOwner    = req.user.userId === userId;
    const isSuperAdmin = callerRole === "super_admin";
    const isInstAdmin = callerRole === "institute_admin";

    if (!isOwner && !isSuperAdmin && !isInstAdmin) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    if (isInstAdmin && !isOwner && !isSuperAdmin) {
      const targetUser = await User.findOne({ userId }, { instituteName: 1 }).lean();
      if (!targetUser) return res.status(404).json({ success: false, message: "User not found." });
      if (!isInstituteAllowed(req, targetUser.instituteName)) {
        return res.status(403).json({ success: false, message: "You can only access records for your own institute." });
      }
    }

    const records = await ActivityRecord.find({ userUUID: userId, inRecycleBin: { $ne: true } }, { moduleName: 1, formFields: 1 }).lean();
    const modules = {};
    for (const r of records) modules[r.moduleName] = r.formFields;
    return res.json({ success: true, modules });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /data/:idOrModuleId — Smart BIN: soft-delete with duplicate detection
//
// Flow:
//   1. Find the record(s).
//   2. For each record, run duplicate detection.
//   3a. Confirmed duplicate (confidence ≥ 0.90):
//       → Hard delete + audit log ("DUPLICATE_PERMANENT_DELETE")
//   3b. Unique/valuable (default):
//       → Soft delete: inRecycleBin=true, create CollectionBin entry
//       → Archive KnowledgeRecords
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/data/:idOrModuleId", authenticateToken, async (req, res) => {
  try {
    const { idOrModuleId } = req.params;
    const userUUID     = req.user.userId;
    const instituteId  = req.user.instituteName || "";
    const username     = req.user.username || userUUID;

    // ── 1. Find the record(s) ──────────────────────────────────────────────
    let records = [];
    const isMongo = /^[0-9a-fA-F]{24}$/.test(idOrModuleId) && mongoose.Types.ObjectId.isValid(idOrModuleId);

    if (isMongo) {
      const filter = req.user.role === "super_admin"
        ? { _id: idOrModuleId, inRecycleBin: { $ne: true } }
        : { _id: idOrModuleId, userUUID, inRecycleBin: { $ne: true } };
      const rec = await ActivityRecord.findOne(filter).lean();
      if (rec) records = [rec];
    } else {
      records = await ActivityRecord.find({
        moduleName: idOrModuleId,
        userUUID,
        inRecycleBin: { $ne: true },
      }).lean();
    }

    if (records.length === 0) {
      return res.status(404).json({ success: false, message: "Record not found." });
    }

    const results = { softDeleted: 0, permanentlyDeleted: 0 };

    for (const record of records) {
      // ── 2. Duplicate detection ─────────────────────────────────────────
      let dupCheck = { isDuplicate: false, shouldPermanentlyDelete: false, confidence: 0, reason: "" };
      try {
        dupCheck = await checkDuplicate({
          record,
          instituteId,
          excludeId: record._id,
        });
      } catch (_) {
        // If detector fails, default to safe path: move to BIN
      }

      // ── 3a. Confirmed duplicate → permanent delete ─────────────────────
      if (dupCheck.shouldPermanentlyDelete) {
        await ActivityRecord.deleteOne({ _id: record._id });

        // Audit the permanent deletion
        setImmediate(async () => {
          try {
            await AuditLog.create({
              action:          "DUPLICATE_PERMANENT_DELETE",
              entityType:      "ActivityRecord",
              entityId:        record._id.toString(),
              performedBy:     userUUID,
              instituteName:   instituteId,
              details: {
                reason:           dupCheck.reason,
                confidence:       dupCheck.confidence,
                matchedRecordId:  dupCheck.matchedRecordId,
                moduleId:         record.moduleId || record.moduleName,
              },
            });
          } catch (_) {}
        });

        results.permanentlyDeleted++;
        continue;
      }

      // ── 3b. Unique/valuable → soft delete to BIN ──────────────────────
      // Create a CollectionBin entry for this individual record
      const binEntry = await CollectionBin.create({
        originalBundleId:  record.moduleId || `RECORD_${record._id}`,
        immutableCollId:   null,
        name:              `[Deleted Record] ${record.moduleName || record.moduleId || "Record"}`,
        icon:              "🗃️",
        subtitle:          dupCheck.isDuplicate
          ? `⚠️ Possible duplicate (${Math.round(dupCheck.confidence * 100)}% similarity) — kept for review`
          : "Deleted from Data Manager",
        instituteName:     instituteId,
        moduleCount:       0,
        recordCount:       1,
        moduleIds:         [],
        sourceDocumentIds: record.sourceDocumentId ? [record.sourceDocumentId] : [],
        deletedAt:         new Date(),
        deletedBy:         userUUID,
        deleteReason:      dupCheck.isDuplicate
          ? `Possible duplicate (${Math.round(dupCheck.confidence * 100)}% similarity): ${dupCheck.reason}`
          : "Manually deleted by user",
        status:            "SOFT_DELETED",
      });

      // Soft-delete the ActivityRecord
      await ActivityRecord.updateOne(
        { _id: record._id },
        { $set: { inRecycleBin: true, binId: binEntry.binId } }
      );

      // Archive KnowledgeRecords (non-blocking)
      setImmediate(async () => {
        try {
          await knowledge.archiveRecord({
            recordId:    record._id.toString(),
            userId:      userUUID,
            instituteId: instituteId,
            username,
            moduleId:    record.moduleId || record.moduleName || "",
            archiveSource: "bin",
          }, req);
        } catch (_) {}
      });

      results.softDeleted++;
    }

    cache.invalidatePrefix(`records_${userUUID}`);
    cache.invalidatePrefix(`stats_${userUUID}`);
    cache.invalidatePrefix(`activityCounts_`);

    return res.json({
      success:       true,
      message:       `${results.softDeleted} record(s) moved to Recycle Bin, ${results.permanentlyDeleted} duplicate(s) permanently removed.`,
      softDeleted:   results.softDeleted,
      permanentlyDeleted: results.permanentlyDeleted,
    });
  } catch (err) {
    console.error("[DELETE /data] error:", err.message);
    return res.status(500).json({ success: false, message: "Server error." });
  }
});

module.exports = router;

