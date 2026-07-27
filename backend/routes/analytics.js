/**
 * routes/analytics.js — Institutional Intelligence REST API.
 *
 * All routes require authentication. Admin-level routes additionally
 * require authorizeRoles middleware.
 *
 * GET  /api/analytics/institution    — Full institutional intelligence snapshot
 * GET  /api/analytics/trends         — 12-month historical trends
 * GET  /api/analytics/departments    — Department benchmarking matrix
 * GET  /api/analytics/department/:dept — Single department deep-dive
 * GET  /api/analytics/accreditation  — All framework readiness (parallel)
 * GET  /api/analytics/accreditation/:framework — Single framework readiness
 * POST /api/analytics/refresh        — Force snapshot recomputation (admin)
 * GET  /api/analytics/data-quality   — Data quality metrics
 * GET  /api/analytics/faculty/:userId — Faculty portfolio analytics
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache   = require("../config/cache");
const logger  = require("../utils/logger");

const {
  computeInstitutionSnapshot,
  computeDepartmentSnapshot,
  getTrendData,
  getLatestInstitutionSnapshot,
} = require("../services/analyticsAggregator");

const {
  computeAllFrameworks,
  computeFrameworkReadiness,
} = require("../services/accreditationEngine");

const KnowledgeRecord = require("../models/KnowledgeRecord");
const AssignedModule  = require("../models/AssignedModule");
const { User }        = require("../models/User");
const AuditLog        = require("../models/AuditLog");

const ADMIN_ROLES = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── Helper: resolve instituteId from request ─────────────────────────────
function resolveInstituteId(req) {
  if (req.user.role === "super_admin") return req.query.instituteId || null;
  return req.user.instituteName || "";
}

// ── GET /api/analytics/institution ──────────────────────────────────────
router.get("/institution", authenticateToken, async (req, res) => {
  try {
    const instituteId = resolveInstituteId(req);
    const forceRefresh = req.query.refresh === "true";

    let result;
    if (forceRefresh) {
      result = await computeInstitutionSnapshot(instituteId);
    } else {
      result = await getLatestInstitutionSnapshot(instituteId);
    }

    res.json({ success: true, data: result, instituteId });
  } catch (err) {
    logger.error("GET /api/analytics/institution error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── GET /api/analytics/trends ────────────────────────────────────────────
router.get("/trends", authenticateToken, async (req, res) => {
  try {
    const instituteId = resolveInstituteId(req);
    const months = parseInt(req.query.months) || 12;
    const cacheKey = `trends_${instituteId}_${months}`;

    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached });

    const trends = await getTrendData(instituteId, months);

    // If no historical snapshots, compute current and return single point
    if (trends.length === 0) {
      const current = await getLatestInstitutionSnapshot(instituteId);
      const period = new Date().toISOString().substring(0, 7);
      const point = {
        period,
        submissionRate: current.metrics?.submissionRate ?? 0,
        knowledgeGrowth: current.metrics?.knowledgeGrowth ?? 0,
        institutionalHealthScore: current.metrics?.institutionalHealthScore ?? 0,
        dataQualityScore: current.metrics?.dataQualityScore ?? 0,
        aiSuccessRate: current.metrics?.aiSuccessRate ?? 0,
      };
      cache.set(cacheKey, [point], 900);
      return res.json({ success: true, data: [point] });
    }

    cache.set(cacheKey, trends, 900);
    res.json({ success: true, data: trends });
  } catch (err) {
    logger.error("GET /api/analytics/trends error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── GET /api/analytics/departments ───────────────────────────────────────
router.get(
  "/departments",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const instituteId = resolveInstituteId(req);
      const cacheKey = `dept_analytics_${instituteId}`;

      const cached = cache.get(cacheKey);
      if (cached) return res.json({ success: true, data: cached });

      const snapshot = await getLatestInstitutionSnapshot(instituteId);
      const breakdown = snapshot.departmentBreakdown || [];

      // Enrich with module submission rates per department
      const deptNames = [...new Set(breakdown.map(d => d.department).filter(Boolean))];

      const enriched = await Promise.all(deptNames.map(async dept => {
        const [assigned, submitted, kbCount] = await Promise.all([
          AssignedModule.countDocuments({ instituteId, department: dept }),
          AssignedModule.countDocuments({ instituteId, department: dept, status: "submitted" }),
          KnowledgeRecord.countDocuments({ instituteId, department: dept, status: "active" }),
        ]);

        const base = breakdown.find(d => d.department === dept) || {};
        return {
          department: dept,
          faculty: base.faculty || 0,
          students: base.students || 0,
          submissionRate: assigned > 0 ? Math.round((submitted / assigned) * 100) : 0,
          modulesAssigned: assigned,
          modulesSubmitted: submitted,
          knowledgeRecords: kbCount,
          healthScore: base.healthScore || 0,
        };
      }));

      // Sort by healthScore descending (best departments first)
      enriched.sort((a, b) => b.submissionRate - a.submissionRate);

      cache.set(cacheKey, enriched, 600);
      res.json({ success: true, data: enriched });
    } catch (err) {
      logger.error("GET /api/analytics/departments error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── GET /api/analytics/department/:dept ──────────────────────────────────
router.get("/department/:dept", authenticateToken, async (req, res) => {
  try {
    const instituteId = resolveInstituteId(req);
    const dept = decodeURIComponent(req.params.dept);

    const metrics = await computeDepartmentSnapshot(instituteId, dept);

    // Top faculty in department by submission count
    const topFaculty = await AssignedModule.aggregate([
      { $match: { instituteId, department: dept, status: "submitted" } },
      { $group: { _id: "$userId", count: { $sum: 1 }, userName: { $first: "$userName" } } },
      { $sort: { count: -1 } },
      { $limit: 5 }
    ]);

    res.json({ success: true, data: { department: dept, metrics, topFaculty } });
  } catch (err) {
    logger.error("GET /api/analytics/department/:dept error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── GET /api/analytics/accreditation ─────────────────────────────────────
router.get(
  "/accreditation",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const instituteId = resolveInstituteId(req);
      const cacheKey = `accreditation_all_${instituteId}`;

      const cached = cache.get(cacheKey);
      if (cached) return res.json({ success: true, data: cached });

      const data = await computeAllFrameworks(instituteId);

      cache.set(cacheKey, data, 1800); // Cache 30 min (KB doesn't change that fast)
      res.json({ success: true, data });
    } catch (err) {
      logger.error("GET /api/analytics/accreditation error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── GET /api/analytics/accreditation/:framework ───────────────────────────
router.get(
  "/accreditation/:framework",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const instituteId = resolveInstituteId(req);
      const { framework } = req.params;
      const cacheKey = `accreditation_${framework}_${instituteId}`;

      const cached = cache.get(cacheKey);
      if (cached) return res.json({ success: true, data: cached });

      const data = await computeFrameworkReadiness(instituteId, framework);

      cache.set(cacheKey, data, 1800);
      res.json({ success: true, data });
    } catch (err) {
      logger.error(`GET /api/analytics/accreditation/${req.params.framework} error:`, err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── POST /api/analytics/refresh ──────────────────────────────────────────
router.post(
  "/refresh",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const instituteId = resolveInstituteId(req);
      logger.info(`[analytics] Manual refresh triggered by ${req.user.userId} for ${instituteId}`);

      const result = await computeInstitutionSnapshot(instituteId);

      // Invalidate related caches
      cache.del(`analytics_snapshot_${instituteId}`);
      cache.del(`dept_analytics_${instituteId}`);
      cache.del(`accreditation_all_${instituteId}`);

      res.json({ success: true, message: "Snapshot refreshed", healthScore: result.metrics.institutionalHealthScore });
    } catch (err) {
      logger.error("POST /api/analytics/refresh error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── GET /api/analytics/data-quality ──────────────────────────────────────
router.get("/data-quality", authenticateToken, async (req, res) => {
  try {
    const instituteId = resolveInstituteId(req);
    const baseQuery = instituteId ? { instituteId } : {};
    const cacheKey = `data_quality_${instituteId}`;

    const cached = cache.get(cacheKey);
    if (cached) return res.json({ success: true, data: cached });

    const [
      totalRecords, lowConfidenceRecords, archivedRecords,
      totalAssigned, submittedModules,
      dataSourceBreakdown,
    ] = await Promise.all([
      KnowledgeRecord.countDocuments({ ...baseQuery, status: "active" }),
      KnowledgeRecord.countDocuments({ ...baseQuery, status: "active", confidence: { $lt: 0.7 } }),
      KnowledgeRecord.countDocuments({ ...baseQuery, status: "archived" }),
      AssignedModule.countDocuments(baseQuery),
      AssignedModule.countDocuments({ ...baseQuery, status: "submitted" }),
      KnowledgeRecord.aggregate([
        { $match: { ...baseQuery, status: "active" } },
        { $group: { _id: "$dataSource", count: { $sum: 1 } } }
      ]),
    ]);

    const submissionCompleteness = totalAssigned > 0
      ? Math.round((submittedModules / totalAssigned) * 100) : 0;
    const confidenceScore = totalRecords > 0
      ? Math.round(((totalRecords - lowConfidenceRecords) / totalRecords) * 100) : 0;
    const overallQuality = Math.round((submissionCompleteness * 0.5) + (confidenceScore * 0.5));

    const data = {
      totalActiveRecords: totalRecords,
      archivedRecords,
      lowConfidenceCount: lowConfidenceRecords,
      submissionCompleteness,
      confidenceScore,
      overallQualityScore: overallQuality,
      dataSourceBreakdown: dataSourceBreakdown.map(d => ({ source: d._id || "unknown", count: d.count })),
    };

    cache.set(cacheKey, data, 600);
    res.json({ success: true, data });
  } catch (err) {
    logger.error("GET /api/analytics/data-quality error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── GET /api/analytics/faculty/:userId ───────────────────────────────────
router.get("/faculty/:userId", authenticateToken, async (req, res) => {
  try {
    const { userId } = req.params;
    const instituteId = resolveInstituteId(req);

    // Authorization: faculty can only see their own data
    const isAdmin = ADMIN_ROLES.includes(req.user.role);
    if (!isAdmin && req.user.userId !== userId) {
      return res.status(403).json({ success: false, error: "Access denied." });
    }

    const [assigned, submitted, inProgress, kbRecords, topModules] = await Promise.all([
      AssignedModule.countDocuments({ userId, instituteId }),
      AssignedModule.countDocuments({ userId, instituteId, status: "submitted" }),
      AssignedModule.countDocuments({ userId, instituteId, status: "in_progress" }),
      KnowledgeRecord.countDocuments({ userId, instituteId, status: "active" }),
      AssignedModule.aggregate([
        { $match: { userId, instituteId, status: "submitted" } },
        { $group: { _id: "$moduleId", moduleName: { $first: "$moduleName" }, count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 }
      ])
    ]);

    res.json({
      success: true,
      data: {
        userId,
        modulesAssigned: assigned,
        modulesSubmitted: submitted,
        modulesInProgress: inProgress,
        submissionRate: assigned > 0 ? Math.round((submitted / assigned) * 100) : 0,
        knowledgeContributions: kbRecords,
        topModules: topModules.map(m => ({ moduleId: m._id, name: m.moduleName, count: m.count })),
      }
    });
  } catch (err) {
    logger.error("GET /api/analytics/faculty/:userId error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
