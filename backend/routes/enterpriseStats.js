/**
 * routes/enterpriseStats.js — Enterprise AI analytics dashboard API.
 *
 * GET /api/enterprise/stats — Returns:
 *   - AI Success Rate
 *   - Average Auto Fill %
 *   - Average Processing Time
 *   - Documents Processed
 *   - Knowledge Growth (last 30 days)
 *   - Template Count
 *   - Failed Jobs
 *   - Retry Queue Count
 *
 * Admin-only, institute-scoped.
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache = require("../config/cache");

const AuditLog       = require("../models/AuditLog");
const ProcessingJob  = require("../models/ProcessingJob");
const KnowledgeRecord = require("../models/KnowledgeRecord");
const ModuleTemplate = require("../models/ModuleTemplate");
const { User }       = require("../models/User");
const AssignedModule = require("../models/AssignedModule");

// ── GET /api/enterprise/stats ────────────────────────────────────────────
router.get(
  "/stats",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const instituteId = req.user.role === "super_admin" ? null : (req.user.instituteName || "");
      const cacheKey = `enterprise_stats_${instituteId || "global"}`;

      const cached = cache.get(cacheKey);
      if (cached) return res.json({ success: true, ...cached });

      const baseQuery = instituteId ? { instituteId } : {};

      // Run all queries in parallel
      const [
        totalAutoFills,
        successAutoFills,
        autoFillAudits,
        totalProcessed,
        avgProcessingTime,
        knowledgeGrowth30d,
        totalKnowledge,
        templateCount,
        failedJobs,
        retryQueue,
        queueCompleted,
        totalUsers,
        completeUsers,
        popularModules
      ] = await Promise.all([
        // AI Success Rate — count of auto_fill audits
        AuditLog.countDocuments({ ...baseQuery, action: "auto_fill" }),
        AuditLog.countDocuments({ ...baseQuery, action: "auto_fill", success: true }),

        // Average Auto Fill % — from audit metadata
        AuditLog.find(
          { ...baseQuery, action: "auto_fill", success: true },
          { "metadata.fillPercentage": 1 }
        ).sort({ createdAt: -1 }).limit(100).lean(),

        // Documents Processed — total uploads
        AuditLog.countDocuments({ ...baseQuery, action: { $in: ["upload", "auto_fill", "module_generated"] } }),

        // Average Processing Time
        AuditLog.aggregate([
          { $match: { ...baseQuery, action: "auto_fill", durationMs: { $gt: 0 } } },
          { $group: { _id: null, avgMs: { $avg: "$durationMs" } } },
        ]),

        // Knowledge Growth (last 30 days)
        KnowledgeRecord.countDocuments({
          ...(instituteId ? { instituteId } : {}),
          createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        }),

        // Total Knowledge
        KnowledgeRecord.countDocuments(instituteId ? { instituteId } : {}),

        // Template Count
        ModuleTemplate.countDocuments(instituteId ? { instituteId } : {}),

        // Failed Jobs
        ProcessingJob.countDocuments({ ...baseQuery, status: "failed" }),

        // Retry Queue (failed jobs that haven't exceeded maxRetries)
        ProcessingJob.countDocuments({
          ...baseQuery,
          status: "failed",
          $expr: { $lt: ["$retryCount", "$maxRetries"] },
        }),

        // Completed jobs (for processing time)
        ProcessingJob.countDocuments({ ...baseQuery, status: "completed" }),

        // Completeness: Total users vs Users with complete profiles
        User.countDocuments({ ...baseQuery, role: { $in: ["faculty", "student"] } }),
        User.countDocuments({
          ...baseQuery,
          role: { $in: ["faculty", "student"] },
          department: { $exists: true, $ne: "" },
          phone: { $exists: true, $ne: "" },
          designation: { $exists: true, $ne: "" }
        }),

        // Most used modules
        AssignedModule.aggregate([
          { $match: { status: "submitted", ...(instituteId ? { instituteId } : {}) } },
          { $group: { _id: "$moduleName", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 3 }
        ])
      ]);

      // Calculate average auto fill percentage
      let avgAutoFillPct = 0;
      if (autoFillAudits.length > 0) {
        const validPcts = autoFillAudits
          .map(a => a.metadata?.fillPercentage)
          .filter(p => typeof p === "number" && p >= 0);
        if (validPcts.length > 0) {
          avgAutoFillPct = Math.round(validPcts.reduce((a, b) => a + b, 0) / validPcts.length);
        }
      }

      const stats = {
        aiSuccessRate:       totalAutoFills > 0 ? Math.round((successAutoFills / totalAutoFills) * 100) : 0,
        avgAutoFillPct,
        avgProcessingTimeMs: avgProcessingTime[0]?.avgMs ? Math.round(avgProcessingTime[0].avgMs) : 0,
        documentsProcessed:  totalProcessed,
        knowledgeGrowth30d,
        totalKnowledge,
        templateCount,
        failedJobs,
        retryQueue,
        completedJobs: queueCompleted,
        usersTotal: totalUsers,
        usersComplete: completeUsers,
        profileCompletenessPct: totalUsers > 0 ? Math.round((completeUsers / totalUsers) * 100) : 0,
        popularModules: popularModules.map(m => ({ name: m._id, count: m.count }))
      };

      cache.set(cacheKey, stats, 120); // Cache for 2 min
      res.json({ success: true, ...stats });
    } catch (err) {
      console.error("GET /api/enterprise/stats error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
