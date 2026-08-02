/**
 * routes/integrity.js — Data Integrity Verification API.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * POST /api/integrity/verify-document/:documentId — On-demand document check
 * GET  /api/integrity/reports                     — List integrity reports
 * GET  /api/integrity/reports/:reportId           — Get specific report
 * POST /api/integrity/batch-verify               — Trigger background sweep
 * GET  /api/integrity/audit-chain/verify         — Verify audit log chain
 */
const express = require("express");
const router  = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const IntegrityReport = require("../models/IntegrityReport");
const {
  verifyDocument,
  batchVerify,
}  = require("../services/integrityVerificationService");
const { verifyChain, exportAuditTrail } = require("../services/auditService");
const { logAuditWithTraceAsync } = require("../services/auditService");
const logger = require("../utils/logger");

const ADMIN_ROLES = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── POST /api/integrity/verify-document/:documentId ──────────────────────────

router.post("/verify-document/:documentId", authenticateToken, async (req, res) => {
  try {
    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      instituteName: req.user.instituteName || "",
    };

    const report = await verifyDocument(req.params.documentId, actor);

    logAuditWithTraceAsync(
      report.overallStatus === "FAIL" ? "document_integrity_failed" : "document_integrity_verified",
      req,
      `Integrity verification: ${report.overallStatus}`,
      { documentId: req.params.documentId, reportId: report.reportId, status: report.overallStatus }
    );

    return res.json({ success: true, data: report });
  } catch (err) {
    logger.error("[IntegrityRoute] verify-document failed:", { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/integrity/reports ────────────────────────────────────────────────

router.get("/reports", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { page = 1, limit = 20, status, entityType, verificationType } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const query = { instituteId: req.user.instituteName || "" };
    if (status)           query.overallStatus    = status;
    if (entityType)       query.entityType       = entityType;
    if (verificationType) query.verificationType = verificationType;

    const [reports, total] = await Promise.all([
      IntegrityReport.find(query)
        .sort({ runAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select("-checks") // Exclude verbose checks in list view
        .lean(),
      IntegrityReport.countDocuments(query),
    ]);

    return res.json({
      success: true,
      data:    reports,
      meta:    { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/integrity/reports/:reportId ──────────────────────────────────────

router.get("/reports/:reportId", authenticateToken, async (req, res) => {
  try {
    const report = await IntegrityReport.findOne({ reportId: req.params.reportId }).lean();
    if (!report) return res.status(404).json({ error: "Report not found" });

    // Institute scoping
    if (report.instituteId && report.instituteId !== req.user.instituteName &&
        req.user.role !== "super_admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    return res.json({ success: true, data: report });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/integrity/batch-verify ─────────────────────────────────────────

router.post("/batch-verify", authenticateToken, authorizeRoles("super_admin", "university_admin", "institute_admin"), async (req, res) => {
  try {
    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      instituteName: req.user.instituteName || "",
    };

    // Run asynchronously — return immediately with acknowledgment
    const startedAt = new Date();
    setImmediate(async () => {
      try {
        const result = await batchVerify(req.user.instituteName || "", actor);
        logger.info("[IntegrityRoute] Batch verify complete:", result);
      } catch (err) {
        logger.error("[IntegrityRoute] Batch verify failed:", { error: err.message });
      }
    });

    return res.json({
      success: true,
      message: "Batch integrity verification started in background",
      startedAt: startedAt.toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/integrity/audit-chain/verify ─────────────────────────────────────

router.get("/audit-chain/verify", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const result = await verifyChain(req.user.instituteName || null, { startDate, endDate });

    logAuditWithTraceAsync(
      result.valid ? "audit_chain_verified" : "audit_chain_broken",
      req,
      result.message,
      { total: result.total, brokenAt: result.brokenAt, valid: result.valid }
    );

    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/integrity/audit-trail/export ─────────────────────────────────────

router.get("/audit-trail/export", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { action, userId, startDate, endDate, success, includeMetadata = "false" } = req.query;

    const trail = await exportAuditTrail(
      req.user.instituteName || null,
      { action, userId, startDate, endDate, success: success === "true" ? true : success === "false" ? false : undefined },
      { includeMetadata: includeMetadata === "true" }
    );

    logAuditWithTraceAsync("compliance_report_generated", req,
      `Audit trail exported: ${trail.returned} events`,
      { returned: trail.returned, total: trail.total, chainValid: trail.chainValid }
    );

    // Return as downloadable JSON
    if (req.query.download === "true") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition",
        `attachment; filename="audit_trail_${new Date().toISOString().slice(0, 10)}.json"`);
      return res.send(Buffer.from(JSON.stringify(trail, null, 2)));
    }

    return res.json({ success: true, data: trail });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
