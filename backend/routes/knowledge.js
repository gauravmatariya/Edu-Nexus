/**
 * routes/knowledge.js — Knowledge Base API endpoints.
 *
 * Internal APIs for searching, profiling, and auditing
 * the Enterprise Knowledge Base. These endpoints will also
 * power Phase 3 (AI Auto Fill Engine).
 *
 * All endpoints are institute-isolated and role-protected.
 */

const express = require("express");
const router = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const axios = require("axios");
const KnowledgeRecord = require("../models/KnowledgeRecord");
const KnowledgeAudit  = require("../models/KnowledgeAudit");
const knowledge = require("../services/knowledge");

const KNOWLEDGE_AI_URL = process.env.KNOWLEDGE_AI_URL || "http://127.0.0.1:8000/api/v1/knowledge";

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/search
// Full-text + filtered search across the knowledge base
// ─────────────────────────────────────────────────────────────────────────────
router.get("/search", authenticateToken, async (req, res) => {
  try {
    const { q, field, department, moduleId, userId, limit } = req.query;
    const callerRole = req.user.role;

    // Institute isolation
    let instituteId;
    if (callerRole === "super_admin" || callerRole === "university_admin") {
      instituteId = req.query.instituteId || undefined; // can search across all
    } else {
      instituteId = req.user.instituteName;
    }

    const results = await knowledge.searchKnowledge({
      instituteId,
      query: q,
      field,
      department,
      moduleId,
      userId: callerRole === "faculty" || callerRole === "student" ? req.user.userId : userId,
      limit: parseInt(limit) || 50,
    });

    res.json({ success: true, count: results.length, results });
  } catch (err) {
    console.error("GET /api/knowledge/search error:", err.message);
    res.status(500).json({ error: "Knowledge search failed: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/profile/:userId
// Build the master profile for a person
// ─────────────────────────────────────────────────────────────────────────────
router.get("/profile/:userId", authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.params.userId;
    const callerRole = req.user.role;

    // Non-admin users can only view their own profile
    if (
      callerRole !== "super_admin" &&
      callerRole !== "university_admin" &&
      callerRole !== "institute_admin" &&
      callerRole !== "admin" &&
      req.user.userId !== targetUserId
    ) {
      return res.status(403).json({ error: "You can only view your own profile." });
    }

    // Institute isolation for institute_admin
    let instituteId;
    if (callerRole === "super_admin" || callerRole === "university_admin") {
      instituteId = req.query.instituteId || "";
      // If no institute specified, fetch from all institutes
      if (!instituteId) {
        const firstRecord = await KnowledgeRecord.findOne({ userId: targetUserId, status: "active" }).lean();
        instituteId = firstRecord?.instituteId || "";
      }
    } else {
      instituteId = req.user.instituteName || "";
    }

    const profile = await knowledge.buildProfile(targetUserId, instituteId);

    res.json({ success: true, userId: targetUserId, instituteId, profile });
  } catch (err) {
    console.error("GET /api/knowledge/profile error:", err.message);
    res.status(500).json({ error: "Failed to build profile: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/history/:moduleId/:fieldName
// Version history for a specific field
// ─────────────────────────────────────────────────────────────────────────────
router.get("/history/:moduleId/:fieldName", authenticateToken, async (req, res) => {
  try {
    const { moduleId, fieldName } = req.params;
    const userId = req.query.userId || req.user.userId;
    const callerRole = req.user.role;

    // Non-admin users can only view their own history
    if (
      callerRole !== "super_admin" &&
      callerRole !== "university_admin" &&
      callerRole !== "institute_admin" &&
      callerRole !== "admin" &&
      req.user.userId !== userId
    ) {
      return res.status(403).json({ error: "Unauthorized." });
    }

    const instituteId = req.user.instituteName || "";

    const history = await knowledge.getFieldHistory({
      instituteId: callerRole === "super_admin" ? undefined : instituteId,
      userId,
      moduleId,
      fieldName,
    });

    res.json({ success: true, count: history.length, history });
  } catch (err) {
    console.error("GET /api/knowledge/history error:", err.message);
    res.status(500).json({ error: "Failed to fetch history: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/people
// Find people in the knowledge base (for AI lookups)
// ─────────────────────────────────────────────────────────────────────────────
router.get("/people", authenticateToken, async (req, res) => {
  try {
    const { q, department, limit } = req.query;
    const callerRole = req.user.role;

    let instituteId;
    if (callerRole === "super_admin" || callerRole === "university_admin") {
      instituteId = req.query.instituteId || "";
    } else {
      instituteId = req.user.instituteName || "";
    }

    if (!instituteId) {
      return res.json({ success: true, count: 0, people: [] });
    }

    const people = await knowledge.findPeople(instituteId, {
      department,
      query: q,
      limit: parseInt(limit) || 100,
    });

    res.json({ success: true, count: people.length, people });
  } catch (err) {
    console.error("GET /api/knowledge/people error:", err.message);
    res.status(500).json({ error: "Failed to find people: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/audit/:knowledgeId
// Audit trail for a specific knowledge record
// ─────────────────────────────────────────────────────────────────────────────
router.get("/audit/:knowledgeId", authenticateToken, async (req, res) => {
  try {
    const trail = await knowledge.getAuditTrail(req.params.knowledgeId);
    res.json({ success: true, count: trail.length, audit: trail });
  } catch (err) {
    console.error("GET /api/knowledge/audit error:", err.message);
    res.status(500).json({ error: "Failed to fetch audit trail: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/stats
// Knowledge base statistics for the dashboard
// ─────────────────────────────────────────────────────────────────────────────
router.get("/stats", authenticateToken, async (req, res) => {
  try {
    const callerRole = req.user.role;
    const filter = { status: "active" };

    if (callerRole !== "super_admin" && callerRole !== "university_admin") {
      filter.instituteId = req.user.instituteName || "";
    }

    const [totalActive, totalArchived, uniqueUsers, uniqueModules] = await Promise.all([
      KnowledgeRecord.countDocuments({ ...filter, status: "active" }),
      KnowledgeRecord.countDocuments({ ...filter, status: "archived" }),
      KnowledgeRecord.distinct("userId", filter),
      KnowledgeRecord.distinct("moduleId", filter),
    ]);

    res.json({
      success: true,
      stats: {
        totalActive,
        totalArchived,
        uniqueUsers: uniqueUsers.length,
        uniqueModules: uniqueModules.length,
      },
    });
  } catch (err) {
    console.error("GET /api/knowledge/stats error:", err.message);
    res.status(500).json({ error: "Failed to fetch stats: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/knowledge/purge/:knowledgeId
// Permanently remove an archived record (admin only)
// ─────────────────────────────────────────────────────────────────────────────
router.delete(
  "/purge/:knowledgeId",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const record = await KnowledgeRecord.findById(req.params.knowledgeId);
      if (!record) {
        return res.status(404).json({ error: "Knowledge record not found." });
      }
      if (record.status !== "archived") {
        return res.status(400).json({ error: "Only archived records can be purged. Archive the record first." });
      }

      // Audit the purge
      await KnowledgeAudit.create({
        knowledgeRecordId: record._id,
        action: "purge",
        fieldName: record.fieldName,
        oldValue: record.value,
        newValue: null,
        version: record.version,
        performedBy: req.user.userId,
        username: req.user.username || "",
        role: req.user.role,
        ipAddress: req.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "",
        instituteId: record.instituteId,
        moduleId: record.moduleId,
        reason: "Permanently purged by administrator",
      });

      await KnowledgeRecord.deleteOne({ _id: record._id });

      res.json({ success: true, message: "Record permanently purged." });
    } catch (err) {
      console.error("DELETE /api/knowledge/purge error:", err.message);
      res.status(500).json({ error: "Failed to purge record: " + err.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/record-knowledge/:recordId
// Get all knowledge entries linked to a specific ActivityRecord
// ─────────────────────────────────────────────────────────────────────────────
router.get("/record-knowledge/:recordId", authenticateToken, async (req, res) => {
  try {
    const { recordId } = req.params;

    const records = await KnowledgeRecord.find({ recordId })
      .sort({ fieldName: 1, version: -1 })
      .lean();

    res.json({ success: true, count: records.length, records });
  } catch (err) {
    console.error("GET /api/knowledge/record-knowledge error:", err.message);
    res.status(500).json({ error: "Failed to fetch knowledge: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// NEW PROXIES TO PYTHON KNOWLEDGE LEARNING ENGINE
// ─────────────────────────────────────────────────────────────────────────────

router.post("/merge", authenticateToken, authorizeRoles("super_admin", "university_admin"), async (req, res) => {
  try {
    const { recordIds } = req.body;
    const userId = req.user.userId;
    const instituteId = req.user.instituteName;

    const response = await axios.post(`${KNOWLEDGE_AI_URL}/merge`, {
      record_ids: recordIds,
      user_id: userId,
      institute_id: instituteId
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY }
    });

    res.json(response.data);
  } catch (err) {
    console.error("POST /api/knowledge/merge error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

router.post("/rollback", authenticateToken, authorizeRoles("super_admin", "university_admin"), async (req, res) => {
  try {
    const { recordId, versionId } = req.body;
    const userId = req.user.userId;
    const instituteId = req.user.instituteName;

    const response = await axios.post(`${KNOWLEDGE_AI_URL}/rollback`, {
      record_id: recordId,
      version_id: versionId,
      user_id: userId,
      institute_id: instituteId
    }, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY }
    });

    res.json(response.data);
  } catch (err) {
    console.error("POST /api/knowledge/rollback error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

router.get("/history", authenticateToken, async (req, res) => {
  try {
    const { recordId } = req.query;
    const response = await axios.get(`${KNOWLEDGE_AI_URL}/history`, {
      params: { record_id: recordId },
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY }
    });
    res.json(response.data);
  } catch (err) {
    console.error("GET /api/knowledge/history error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

router.get("/statistics", authenticateToken, authorizeRoles("super_admin", "university_admin"), async (req, res) => {
  try {
    const instituteId = req.user.instituteName;
    const response = await axios.get(`${KNOWLEDGE_AI_URL}/statistics`, {
      params: { institute_id: instituteId },
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY }
    });
    res.json(response.data);
  } catch (err) {
    console.error("GET /api/knowledge/statistics error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/knowledge/confirm-mapping
// Auto-Fill feedback loop: confirm a successful field mapping.
//
// Increments successCount on the matched KnowledgeRecord, adds the confirmed
// alias to FieldMapping.originalNames, and writes a KnowledgeAudit entry.
//
// Body: { standardKey, confirmedAlias, confirmedValue }
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  "/confirm-mapping",
  authenticateToken,
  async (req, res) => {
    try {
      const { standardKey, confirmedAlias, confirmedValue } = req.body;
      const userId      = req.user.userId;
      const instituteId = req.user.instituteName || "";
      const username    = req.user.username || userId;

      if (!standardKey) {
        return res.status(400).json({ error: "standardKey is required." });
      }

      // Institute isolation: users can only confirm mappings for their own institute
      await knowledge.confirmMapping({
        userId,
        instituteId,
        standardKey,
        confirmedAlias: confirmedAlias || "",
        confirmedValue,
        username,
      }, req);

      res.json({
        success: true,
        message: `Mapping confirmed: '${confirmedAlias}' → '${standardKey}'`,
      });
    } catch (err) {
      console.error("POST /api/knowledge/confirm-mapping error:", err.message);
      res.status(500).json({ error: "Failed to confirm mapping: " + err.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/knowledge/search-archived
// Search BIN/archived knowledge for historical Auto-Fill lookups.
// Used by the AI backend to query BIN data directly via the Node API.
//
// Query params: standardKey, field, userId, limit
// ─────────────────────────────────────────────────────────────────────────────
router.get("/search-archived", authenticateToken, async (req, res) => {
  try {
    const { standardKey, field, userId, limit } = req.query;
    const callerRole = req.user.role;

    // Institute isolation
    let instituteId;
    if (callerRole === "super_admin" || callerRole === "university_admin") {
      instituteId = req.query.instituteId || undefined;
    } else {
      instituteId = req.user.instituteName;
    }

    const results = await knowledge.searchArchivedKnowledge({
      instituteId,
      userId: (callerRole === "faculty" || callerRole === "student") ? req.user.userId : userId,
      standardKey,
      field,
      limit: parseInt(limit) || 20,
    });

    res.json({ success: true, count: results.length, results });
  } catch (err) {
    console.error("GET /api/knowledge/search-archived error:", err.message);
    res.status(500).json({ error: "Archived knowledge search failed: " + err.message });
  }
});

module.exports = router;

