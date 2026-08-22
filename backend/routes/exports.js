/**
 * routes/exports.js — Unified Enterprise Export API.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * POST /api/exports/request      — Request an export job
 * GET  /api/exports              — List exports for institute
 * GET  /api/exports/:exportId    — Get single export record
 * GET  /api/exports/:exportId/download — Download export file (authorized)
 * GET  /api/exports/:exportId/validation-report — Integrity report for export
 * DELETE /api/exports/:exportId  — Cancel a PENDING export
 *
 * All exports run through the documentExportEngine which:
 *   1. Creates an ExportRecord
 *   2. Runs pre-export integrity verification
 *   3. Generates output buffer
 *   4. Updates SourceDocument.exportHistory
 *   5. Writes AuditLog
 */
const express = require("express");
const router  = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { Module }         = require("../models/Module");
const ActivityRecord     = require("../models/ActivityRecord");
const SourceDocument     = require("../models/SourceDocument");
const ModuleTemplate     = require("../models/ModuleTemplate");
const ExportRecord       = require("../models/ExportRecord");
const IntegrityReport    = require("../models/IntegrityReport");
const { executeExport }  = require("../services/documentExportEngine");
const { logAuditWithTraceAsync } = require("../services/auditService");
const logger = require("../utils/logger");

const ALL_ROLES = ["super_admin", "university_admin", "institute_admin", "admin", "faculty", "student"];
const ADMIN_ROLES = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── Strategy permission matrix (role → allowed strategies) ───────────────────
const STRATEGY_PERMISSIONS = {
  super_admin:     ["TEMPLATE_REPLICA","INSTITUTIONAL_REPORT","ACCREDITATION_PACK","DEPARTMENT_EXTRACT","FACULTY_REPORT","STATISTICAL_SUMMARY","AI_ENHANCED","ARCHIVAL_PACKAGE","MACHINE_READABLE"],
  university_admin:["TEMPLATE_REPLICA","INSTITUTIONAL_REPORT","ACCREDITATION_PACK","DEPARTMENT_EXTRACT","STATISTICAL_SUMMARY","AI_ENHANCED","ARCHIVAL_PACKAGE","MACHINE_READABLE"],
  institute_admin: ["TEMPLATE_REPLICA","INSTITUTIONAL_REPORT","ACCREDITATION_PACK","DEPARTMENT_EXTRACT","FACULTY_REPORT","STATISTICAL_SUMMARY","ARCHIVAL_PACKAGE","MACHINE_READABLE"],
  admin:           ["TEMPLATE_REPLICA","INSTITUTIONAL_REPORT","DEPARTMENT_EXTRACT","FACULTY_REPORT","STATISTICAL_SUMMARY"],
  faculty:         ["TEMPLATE_REPLICA","FACULTY_REPORT","INSTITUTIONAL_REPORT"],
  student:         ["MACHINE_READABLE"],
};

// ── POST /api/exports/request ─────────────────────────────────────────────────

router.post("/request", authenticateToken, async (req, res) => {
  try {
    const {
      strategy = "INSTITUTIONAL_REPORT",
      outputFormat,
      moduleIds = [],
      sourceDocumentIds = [],
      recordIds = [],
      filters = {},
      exportConfig = {},
    } = req.body;

    const role = req.user.role;
    const allowed = STRATEGY_PERMISSIONS[role] || [];

    if (!allowed.includes(strategy)) {
      return res.status(403).json({
        error: `Role '${role}' is not permitted to use export strategy: ${strategy}`,
        allowedStrategies: allowed,
      });
    }

    // Fetch modules — always enforce institute isolation.
    // When specific moduleIds are given, verify they belong to the caller's institute
    // (or are default/system modules). This prevents cross-institute data access.
    const moduleQuery = moduleIds.length > 0
      ? {
          moduleId: { $in: moduleIds },
          inRecycleBin: { $ne: true },
          $or: [
            { isDefault: true },
            { instituteName: req.user.instituteName },
          ],
        }
      : ADMIN_ROLES.includes(role)
        ? { $or: [{ isDefault: true }, { instituteName: req.user.instituteName }], inRecycleBin: { $ne: true } }
        : { instituteName: req.user.instituteName, role_access: role, inRecycleBin: { $ne: true } };

    const modules = await Module.find(moduleQuery).lean();

    // Fetch records - CRITICAL: Must mirror records.js to only export CURRENT data
    const recordQuery = {
      inRecycleBin: { $ne: true },
      status: { $nin: ["Archived", "Deprecated", "Superseded"] }
    };

    if (recordIds.length > 0) {
      recordQuery._id = { $in: recordIds };
    } else if (moduleIds.length > 0) {
      recordQuery.moduleId = { $in: moduleIds };
    } else if (ADMIN_ROLES.includes(role)) {
      recordQuery.instituteId = req.user.instituteName;
    } else {
      recordQuery.userUUID = req.user.userId;
    }

    const records = await ActivityRecord.find(recordQuery).lean();

    // Fetch source documents
    const sourceDocs = sourceDocumentIds.length > 0
      ? await SourceDocument.find({ documentId: { $in: sourceDocumentIds } })
          .select("-fileData").lean()
      : [];

    // Fetch template if needed for TEMPLATE_REPLICA
    let template = null;
    if (strategy === "TEMPLATE_REPLICA" && moduleIds.length > 0) {
      template = await ModuleTemplate.findOne({ moduleId: { $in: moduleIds } }).lean();
    }

    const payload = {
      modules,
      records,
      sourceDocuments: sourceDocs,
      instituteName:   req.user.instituteName || "",
      generatedBy:     req.user.username || req.user.name || req.user.userId,
      template,
      formData:        exportConfig.formData || {},
      accreditationBody: exportConfig.accreditationBody,
      cycleYear:       exportConfig.cycleYear,
      ...exportConfig,
    };

    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || req.user.name || "",
      role:          req.user.role,
      instituteName: req.user.instituteName || "",
    };

    const result = await executeExport({
      strategy,
      payload,
      actor,
      exportRecordOverrides: { sourceDocumentIds, moduleIds, traceId: req.traceId || "" },
    });

    if (result.validationFailed) {
      return res.status(422).json({
        error: "Pre-export integrity validation failed",
        validationReport: {
          overallStatus: result.integrityReport?.overallStatus,
          checks: result.integrityReport?.checks,
        },
        exportId: result.exportRecord?.exportId,
      });
    }

    logAuditWithTraceAsync("export_completed", req,
      `Export generated: ${strategy} (${result.buffer?.length} bytes)`,
      { exportId: result.exportRecord?.exportId, strategy, moduleCount: modules.length, recordCount: records.length }
    );

    // Stream the file
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(result.fileName)}"`);
    res.setHeader("X-Export-Id",   result.exportRecord?.exportId || "");
    res.setHeader("X-Export-Strategy", strategy);
    res.setHeader("X-Checksum-SHA256", result.exportRecord?.checksumSHA256 || "");

    return res.send(result.buffer);

  } catch (engineError) {
    logger.error("[ExportsRoute] Export request failed:", { error: engineError.message, stack: engineError.stack });
    return res.status(500).json({ error: "Export failed", details: engineError.message });
  }
});

// ── GET /api/exports — List exports ──────────────────────────────────────────

router.get("/", authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, strategy, status } = req.query;
    const role = req.user.role;

    const query = {};
    if (ADMIN_ROLES.includes(role)) {
      query.instituteId = req.user.instituteName || "";
    } else {
      query.requestedBy = req.user.userId;
    }
    if (strategy) query.exportStrategy = strategy;
    if (status)   query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [exports_, total] = await Promise.all([
      ExportRecord.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select("-fileKey -downloadToken")
        .lean(),
      ExportRecord.countDocuments(query),
    ]);

    return res.json({
      success: true,
      data:    exports_,
      meta:    { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/exports/:exportId ─────────────────────────────────────────────

router.get("/:exportId", authenticateToken, async (req, res) => {
  try {
    const record = await ExportRecord.findOne({ exportId: req.params.exportId })
      .select("-fileKey -downloadToken")
      .lean();

    if (!record) return res.status(404).json({ error: "Export record not found" });

    // Access check
    const role = req.user.role;
    if (!ADMIN_ROLES.includes(role) && record.requestedBy !== req.user.userId) {
      return res.status(403).json({ error: "Access denied" });
    }

    return res.json({ success: true, data: record });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/exports/:exportId/validation-report ──────────────────────────

router.get("/:exportId/validation-report", authenticateToken, async (req, res) => {
  try {
    const report = await IntegrityReport.findOne({
      linkedExportId: req.params.exportId,
      verificationType: "export",
    })
      .sort({ runAt: -1 })
      .lean();

    if (!report) return res.status(404).json({ error: "Validation report not found" });

    return res.json({ success: true, data: report });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/exports/:exportId — Cancel pending export ─────────────────

router.delete("/:exportId", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const record = await ExportRecord.findOne({ exportId: req.params.exportId });
    if (!record) return res.status(404).json({ error: "Export record not found" });

    if (!["PENDING", "FAILED"].includes(record.status)) {
      return res.status(409).json({ error: `Cannot cancel export in '${record.status}' state` });
    }

    await ExportRecord.findByIdAndUpdate(record._id, { status: "CANCELLED" });

    return res.json({ success: true, message: "Export cancelled" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
