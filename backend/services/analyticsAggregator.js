/**
 * analyticsAggregator.js — Core institutional analytics computation service.
 *
 * Computes hierarchical intelligence snapshots from live MongoDB data:
 *   - Institution-wide KPIs
 *   - Department-level breakdowns
 *   - Faculty portfolio metrics
 *   - Data quality scores
 *   - Risk flag detection
 *
 * Results are stored in AnalyticsSnapshot for fast dashboard retrieval.
 * Can be called on-demand or scheduled via cron.
 */

const AnalyticsSnapshot = require("../models/AnalyticsSnapshot");
const KnowledgeRecord   = require("../models/KnowledgeRecord");
const AssignedModule    = require("../models/AssignedModule");
const AuditLog          = require("../models/AuditLog");
const ProcessingJob     = require("../models/ProcessingJob");
const { User }          = require("../models/User");
const cache             = require("../config/cache");
const logger            = require("../utils/logger");

const WEIGHT = {
  submissionRate:     0.30,
  profileCompleteness: 0.15,
  dataQuality:        0.25,
  knowledgeGrowth:    0.15,
  aiSuccessRate:      0.15,
};

/**
 * Computes an institutional health score (0-100) from component metrics.
 */
function computeHealthScore(metrics) {
  return Math.round(
    (metrics.submissionRate       * WEIGHT.submissionRate)     +
    (metrics.profileCompleteness  * WEIGHT.profileCompleteness) +
    (metrics.dataQualityScore     * WEIGHT.dataQuality)         +
    (Math.min(metrics.knowledgeGrowth / 50 * 100, 100) * WEIGHT.knowledgeGrowth) +
    (metrics.aiSuccessRate        * WEIGHT.aiSuccessRate)
  );
}

/**
 * Computes a data quality score from submission and knowledge records.
 */
function computeDataQualityScore(submissionRate, avgConfidence, duplicateRate) {
  const confidence  = Math.round(avgConfidence * 100);
  const duplication = Math.max(0, 100 - duplicateRate);
  return Math.round((submissionRate * 0.4) + (confidence * 0.4) + (duplication * 0.2));
}

/**
 * Returns the current analytics period string (e.g., "2026-07").
 */
function getCurrentPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Computes and stores a full institution-level analytics snapshot.
 * @param {string} instituteId
 * @returns {Object} snapshot metrics
 */
async function computeInstitutionSnapshot(instituteId) {
  const period    = getCurrentPeriod();
  const baseQuery = instituteId ? { instituteId } : {};
  const userQuery = instituteId ? { instituteName: instituteId } : {};
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // ── Parallel data fetch ───────────────────────────────────────────────────
  const [
    totalFaculty, totalStudents, usersWithCompleteProfile,
    totalAssigned, totalSubmitted, totalInProgress,
    knowledgeTotal, knowledgeNew, avgConfidenceResult,
    aiTotal, aiSuccess,
    deptBreakdownRaw, topModulesRaw, topKeysRaw,
    completionAvgResult,
  ] = await Promise.all([
    User.countDocuments({ ...userQuery, role: "faculty" }),
    User.countDocuments({ ...userQuery, role: "student" }),
    User.countDocuments({
      ...userQuery,
      role: { $in: ["faculty", "student"] },
      department: { $exists: true, $ne: "" },
      designation: { $exists: true, $ne: "" },
    }),

    AssignedModule.countDocuments(baseQuery),
    AssignedModule.countDocuments({ ...baseQuery, status: "submitted" }),
    AssignedModule.countDocuments({ ...baseQuery, status: "in_progress" }),

    KnowledgeRecord.countDocuments({ ...baseQuery, status: "active" }),
    KnowledgeRecord.countDocuments({
      ...baseQuery, status: "active",
      createdAt: { $gte: thirtyDaysAgo },
    }),
    KnowledgeRecord.aggregate([
      { $match: { ...baseQuery, status: "active" } },
      { $group: { _id: null, avg: { $avg: "$confidence" } } }
    ]),

    AuditLog.countDocuments({ ...baseQuery, action: "auto_fill" }),
    AuditLog.countDocuments({ ...baseQuery, action: "auto_fill", success: true }),

    // Department breakdown
    User.aggregate([
      { $match: { ...userQuery, role: { $in: ["faculty", "student"] } } },
      { $group: {
          _id: { dept: "$department", role: "$role" },
          count: { $sum: 1 }
      }},
      { $sort: { "_id.dept": 1 } }
    ]),

    // Top modules
    AssignedModule.aggregate([
      { $match: { ...baseQuery, status: "submitted" } },
      { $group: { _id: "$moduleId", moduleName: { $first: "$moduleName" }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 }
    ]),

    // Top knowledge keys
    KnowledgeRecord.aggregate([
      { $match: { ...baseQuery, status: "active" } },
      { $group: { _id: "$standardKey", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]),

    // Average module completion
    AssignedModule.aggregate([
      { $match: { ...baseQuery, status: "in_progress" } },
      { $project: {
          completion: {
            $cond: {
              if: { $eq: [{ $size: { $objectToArray: { $ifNull: ["$formData", {}] } } }, 0] },
              then: 0,
              else: {
                $multiply: [
                  { $divide: [
                    { $size: { $filter: {
                      input: { $objectToArray: { $ifNull: ["$formData", {}] } },
                      as: "f",
                      cond: { $ne: ["$$f.v", ""] }
                    }}},
                    { $max: [1, { $size: { $objectToArray: { $ifNull: ["$formData", {}] } } }] }
                  ]},
                  100
                ]
              }
            }
          }
      }},
      { $group: { _id: null, avgCompletion: { $avg: "$completion" } } }
    ])
  ]);

  // ── Process results ───────────────────────────────────────────────────────
  const totalUsers = totalFaculty + totalStudents;
  const profileCompleteness = totalUsers > 0
    ? Math.round((usersWithCompleteProfile / totalUsers) * 100) : 0;

  const submissionRate = totalAssigned > 0
    ? Math.round((totalSubmitted / totalAssigned) * 100) : 0;

  const avgConfidence = avgConfidenceResult[0]?.avg ?? 0;
  const aiSuccessRate = aiTotal > 0 ? Math.round((aiSuccess / aiTotal) * 100) : 0;
  const avgCompletionPct = Math.round(completionAvgResult[0]?.avgCompletion ?? 0);

  // Estimate duplicate rate (simplified: if confidence < 0.7, flag as potential dupe)
  const duplicateRate = 0; // placeholder — full impl uses semantic similarity

  const dataQualityScore = computeDataQualityScore(submissionRate, avgConfidence, duplicateRate);

  const metrics = {
    totalFaculty, totalStudents, profileCompleteness,
    totalModulesAssigned: totalAssigned,
    modulesSubmitted: totalSubmitted,
    modulesInProgress: totalInProgress,
    submissionRate,
    avgCompletionPct,
    knowledgeRecords: knowledgeTotal,
    knowledgeGrowth: knowledgeNew,
    avgDataConfidence: Math.round(avgConfidence * 100) / 100,
    dataQualityScore,
    duplicateRate,
    validationErrorRate: 0,
    aiAutoFillCount: aiTotal,
    aiSuccessRate,
    naacReadinessScore: 0, // Populated by accreditationEngine
    naacCriteriaComplete: 0,
    nirfReadinessScore: 0,
    nbaReadinessScore: 0,
    institutionalHealthScore: 0,
  };

  metrics.institutionalHealthScore = computeHealthScore(metrics);

  // ── Department breakdown ──────────────────────────────────────────────────
  const deptMap = {};
  for (const row of deptBreakdownRaw) {
    const d = row._id.dept || "Unspecified";
    if (!deptMap[d]) deptMap[d] = { department: d, faculty: 0, students: 0, submissionRate: 0, healthScore: 0 };
    if (row._id.role === "faculty") deptMap[d].faculty = row.count;
    if (row._id.role === "student") deptMap[d].students = row.count;
  }

  // Add submission rate per department
  const deptSubmissions = await AssignedModule.aggregate([
    { $match: { ...baseQuery } },
    { $group: {
      _id: { dept: "$department", status: "$status" },
      count: { $sum: 1 }
    }}
  ]);
  const deptTotalMap = {};
  const deptSubmittedMap = {};
  for (const r of deptSubmissions) {
    const d = r._id.dept || "Unspecified";
    deptTotalMap[d] = (deptTotalMap[d] || 0) + r.count;
    if (r._id.status === "submitted") deptSubmittedMap[d] = (deptSubmittedMap[d] || 0) + r.count;
  }
  const departmentBreakdown = Object.values(deptMap).map(d => ({
    ...d,
    submissionRate: deptTotalMap[d.department]
      ? Math.round((deptSubmittedMap[d.department] || 0) / deptTotalMap[d.department] * 100) : 0,
    healthScore: 0, // Could be computed per-dept later
  }));

  // ── Risk detection ────────────────────────────────────────────────────────
  const riskFlags = [];
  if (submissionRate < 50) {
    riskFlags.push({
      type: "low_submission", severity: "high",
      description: `Submission rate is ${submissionRate}% — below recommended threshold of 50%.`,
      affectedEntity: "institution"
    });
  }
  if (dataQualityScore < 60) {
    riskFlags.push({
      type: "data_quality", severity: "medium",
      description: `Data quality score is ${dataQualityScore}/100 — documentation completeness needs attention.`,
      affectedEntity: "institution"
    });
  }
  for (const d of departmentBreakdown) {
    if (d.submissionRate < 30 && (d.faculty + d.students) > 2) {
      riskFlags.push({
        type: "low_submission", severity: "medium",
        description: `${d.department} has only ${d.submissionRate}% submission rate.`,
        affectedEntity: d.department
      });
    }
  }

  // ── Upsert snapshot ───────────────────────────────────────────────────────
  await AnalyticsSnapshot.findOneAndUpdate(
    { instituteId, snapshotType: "institution", entityId: "", period },
    {
      instituteId, snapshotType: "institution", entityId: "", period,
      metrics, departmentBreakdown,
      topModules: topModulesRaw.map(m => ({ moduleId: m._id, moduleName: m.moduleName || m._id, count: m.count })),
      topStandardKeys: topKeysRaw.map(k => ({ key: k._id, count: k.count })),
      riskFlags,
      computedAt: new Date(),
    },
    { upsert: true, new: true }
  );

  logger.info(`[analyticsAggregator] Institution snapshot computed for ${instituteId} | period=${period} | health=${metrics.institutionalHealthScore}`);
  return { metrics, departmentBreakdown, riskFlags };
}

/**
 * Computes department-level snapshot for a specific department.
 */
async function computeDepartmentSnapshot(instituteId, department) {
  const period = getCurrentPeriod();
  const userQuery  = { instituteName: instituteId, department };
  const baseQuery  = { instituteId, department };

  const [faculty, students, assigned, submitted, knowledge] = await Promise.all([
    User.countDocuments({ ...userQuery, role: "faculty" }),
    User.countDocuments({ ...userQuery, role: "student" }),
    AssignedModule.countDocuments(baseQuery),
    AssignedModule.countDocuments({ ...baseQuery, status: "submitted" }),
    KnowledgeRecord.countDocuments({ ...baseQuery, status: "active" }),
  ]);

  const submissionRate = assigned > 0 ? Math.round((submitted / assigned) * 100) : 0;
  const metrics = {
    totalFaculty: faculty, totalStudents: students,
    totalModulesAssigned: assigned, modulesSubmitted: submitted,
    submissionRate, knowledgeRecords: knowledge,
    institutionalHealthScore: Math.round(submissionRate * 0.7 + (knowledge > 0 ? 30 : 0)),
  };

  await AnalyticsSnapshot.findOneAndUpdate(
    { instituteId, snapshotType: "department", entityId: department, period },
    { instituteId, snapshotType: "department", entityId: department, period, metrics, computedAt: new Date() },
    { upsert: true, new: true }
  );

  return metrics;
}

/**
 * Returns historical trend data — one snapshot per month for the last N months.
 */
async function getTrendData(instituteId, months = 12) {
  const snapshots = await AnalyticsSnapshot
    .find({ instituteId, snapshotType: "institution" })
    .sort({ period: -1 })
    .limit(months)
    .lean();

  return snapshots.reverse().map(s => ({
    period: s.period,
    submissionRate:          s.metrics?.submissionRate ?? 0,
    knowledgeGrowth:         s.metrics?.knowledgeGrowth ?? 0,
    institutionalHealthScore: s.metrics?.institutionalHealthScore ?? 0,
    dataQualityScore:        s.metrics?.dataQualityScore ?? 0,
    aiSuccessRate:           s.metrics?.aiSuccessRate ?? 0,
  }));
}

/**
 * Returns latest snapshot metrics for an institution.
 */
async function getLatestInstitutionSnapshot(instituteId) {
  const cacheKey = `analytics_snapshot_${instituteId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const snapshot = await AnalyticsSnapshot
    .findOne({ instituteId, snapshotType: "institution" })
    .sort({ computedAt: -1 })
    .lean();

  if (snapshot) {
    cache.set(cacheKey, snapshot, 900); // Cache 15 min
    return snapshot;
  }

  // Compute on demand if no snapshot exists
  const result = await computeInstitutionSnapshot(instituteId);
  return { metrics: result.metrics, departmentBreakdown: result.departmentBreakdown, riskFlags: result.riskFlags };
}

module.exports = {
  computeInstitutionSnapshot,
  computeDepartmentSnapshot,
  getTrendData,
  getLatestInstitutionSnapshot,
  getCurrentPeriod,
};
