/**
 * routes/reportGenerator.js — AI-powered report generation.
 *
 * POST /api/reports/generate — Generate structured reports:
 *   - NAAC Self-Study Report data
 *   - NBA accreditation data
 *   - NIRF ranking data
 *   - AISHE submission data
 *   - Faculty/Department/Institution reports
 *   - Custom reports
 *
 * Compiles data from Knowledge Base + submitted modules + user profiles.
 * Returns structured JSON for frontend rendering and export.
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache = require("../config/cache");

const { User }         = require("../models/User");
const KnowledgeRecord  = require("../models/KnowledgeRecord");
const AssignedModule   = require("../models/AssignedModule");
const ModuleTemplate   = require("../models/ModuleTemplate");
const ActivityRecord   = require("../models/ActivityRecord");
const { logAuditAsync } = require("../services/auditService");

// ── Report type definitions ──────────────────────────────────────────────
const REPORT_TYPES = {
  faculty_report: {
    name: "Faculty Report",
    icon: "👨‍🏫",
    description: "Comprehensive faculty data including qualifications, publications, and experience.",
  },
  department_report: {
    name: "Department Report",
    icon: "🏢",
    description: "Department-level aggregation of faculty, students, and academic activities.",
  },
  institution_report: {
    name: "Institution Report",
    icon: "🏛️",
    description: "Complete institutional overview with all departments and metrics.",
  },
  naac_report: {
    name: "NAAC Data Report",
    icon: "📊",
    description: "Data organized for NAAC Self-Study Report preparation.",
  },
  nba_report: {
    name: "NBA Data Report",
    icon: "📋",
    description: "Data organized for NBA accreditation documentation.",
  },
  nirf_report: {
    name: "NIRF Data Report",
    icon: "🏆",
    description: "Data organized for NIRF ranking submission.",
  },
  aishe_report: {
    name: "AISHE Data Report",
    icon: "📝",
    description: "Data organized for AISHE annual submission.",
  },
  custom_report: {
    name: "Custom Report",
    icon: "⚙️",
    description: "Custom report with user-selected data categories.",
  },
};

// ── GET /api/reports/types — List available report types ──────────────────
router.get(
  "/types",
  authenticateToken,
  (req, res) => {
    res.json({ success: true, types: REPORT_TYPES });
  }
);

// ── POST /api/reports/generate — Generate a report ───────────────────────
router.post(
  "/generate",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin", "faculty"),
  async (req, res) => {
    try {
      const { reportType, department, filters } = req.body;
      if (!reportType || !REPORT_TYPES[reportType]) {
        return res.status(400).json({ success: false, error: "Invalid report type." });
      }

      const { userId, role } = req.user;
      const instituteId = req.user.instituteName || "";
      const cacheKey = `report_${reportType}_${instituteId}_${department || "all"}`;

      const cached = cache.get(cacheKey);
      if (cached) return res.json({ success: true, report: cached });

      const startTime = Date.now();
      const report = {
        type: reportType,
        ...REPORT_TYPES[reportType],
        generatedAt: new Date().toISOString(),
        generatedBy: userId,
        instituteId,
        sections: [],
      };

      const baseQuery = instituteId ? { instituteName: instituteId } : {};
      const kbQuery = instituteId ? { instituteId } : {};

      // ── Faculty data ────────────────────────────────────────────────
      if (["faculty_report", "department_report", "institution_report", "naac_report", "nba_report", "nirf_report", "aishe_report", "custom_report"].includes(reportType)) {
        const facultyQuery = { ...baseQuery, role: "faculty" };
        if (department) facultyQuery.department = department;

        const faculty = await User.find(facultyQuery)
          .select("username name email department designation qualification specialization experience phone")
          .lean();

        report.sections.push({
          id: "faculty",
          title: "Faculty Information",
          icon: "👨‍🏫",
          count: faculty.length,
          data: faculty.map(f => ({
            name: f.name || f.username,
            email: f.email || "",
            department: f.department || "Not specified",
            designation: f.designation || "Not specified",
            qualification: f.qualification || "Not specified",
            specialization: f.specialization || "Not specified",
            experience: f.experience || "Not specified",
          })),
        });
      }

      // ── Student data ────────────────────────────────────────────────
      if (["department_report", "institution_report", "naac_report", "nirf_report", "aishe_report", "custom_report"].includes(reportType)) {
        const studentQuery = { ...baseQuery, role: "student" };
        if (department) studentQuery.department = department;

        const students = await User.find(studentQuery)
          .select("username name email department")
          .lean();

        report.sections.push({
          id: "students",
          title: "Student Information",
          icon: "🎓",
          count: students.length,
          data: students.map(s => ({
            name: s.name || s.username,
            email: s.email || "",
            department: s.department || "Not specified",
          })),
        });
      }

      // ── Knowledge Base summary ──────────────────────────────────────
      if (["institution_report", "naac_report", "nba_report", "nirf_report", "custom_report"].includes(reportType)) {
        const kbSummary = await KnowledgeRecord.aggregate([
          { $match: { ...kbQuery, isArchived: { $ne: true } } },
          { $group: { _id: "$standardKey", count: { $sum: 1 }, latestValue: { $last: "$value" } } },
          { $sort: { count: -1 } },
          { $limit: 50 },
        ]);

        report.sections.push({
          id: "knowledge_base",
          title: "Knowledge Base Summary",
          icon: "🧠",
          count: kbSummary.length,
          data: kbSummary.map(k => ({
            field: k._id,
            entries: k.count,
            latestValue: k.latestValue || "",
          })),
        });
      }

      // ── Module submissions ──────────────────────────────────────────
      const submissionStats = await AssignedModule.aggregate([
        { $match: { ...(instituteId ? { instituteId } : {}) } },
        { $group: {
          _id: "$status",
          count: { $sum: 1 },
        }},
      ]);

      const statusMap = {};
      for (const s of submissionStats) statusMap[s._id] = s.count;

      report.sections.push({
        id: "submissions",
        title: "Module Submission Status",
        icon: "📬",
        count: Object.values(statusMap).reduce((a, b) => a + b, 0),
        data: {
          submitted: statusMap.submitted || 0,
          inProgress: statusMap.in_progress || 0,
          pending: statusMap.pending || 0,
        },
      });

      // ── Templates ───────────────────────────────────────────────────
      const templateCount = await ModuleTemplate.countDocuments(kbQuery);
      report.sections.push({
        id: "templates",
        title: "Document Templates",
        icon: "📄",
        count: templateCount,
        data: { total: templateCount },
      });

      // ── Department breakdown (for institution reports) ──────────────
      if (["institution_report", "naac_report", "nirf_report", "aishe_report"].includes(reportType)) {
        const deptBreakdown = await User.aggregate([
          { $match: { ...baseQuery, role: { $in: ["faculty", "student"] } } },
          { $group: { _id: { department: "$department", role: "$role" }, count: { $sum: 1 } } },
          { $sort: { "_id.department": 1 } },
        ]);

        const departments = {};
        for (const d of deptBreakdown) {
          const dept = d._id.department || "Unspecified";
          if (!departments[dept]) departments[dept] = { faculty: 0, students: 0 };
          if (d._id.role === "faculty") departments[dept].faculty = d.count;
          if (d._id.role === "student") departments[dept].students = d.count;
        }

        report.sections.push({
          id: "departments",
          title: "Department Breakdown",
          icon: "🏢",
          count: Object.keys(departments).length,
          data: Object.entries(departments).map(([name, counts]) => ({
            department: name,
            ...counts,
            total: counts.faculty + counts.students,
          })),
        });
      }

      const durationMs = Date.now() - startTime;
      report.generationTimeMs = durationMs;

      cache.set(cacheKey, report, 300); // Cache 5 min

      logAuditAsync("export", userId, instituteId,
        `Generated ${REPORT_TYPES[reportType].name}`,
        { reportType, sections: report.sections.length, durationMs },
        { username: req.user.username, role, durationMs }
      );

      res.json({ success: true, report });
    } catch (err) {
      console.error("POST /api/reports/generate error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
