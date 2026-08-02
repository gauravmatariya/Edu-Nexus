/**
 * routes/archival.js — Archival Management API.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * GET  /api/archival                          — List archived documents
 * GET  /api/archival/packages                 — List archival packages
 * GET  /api/archival/packages/:packageId      — Get package manifest
 * GET  /api/archival/retention-report         — Retention status report
 * POST /api/archival/:documentId/initiate     — Manually archive a document
 * POST /api/archival/packages/:packageId/restore — Restore from archive
 * POST /api/archival/:documentId/schedule     — Schedule future archival
 * POST /api/archival/evaluate-retention       — Manually trigger retention eval
 */
const express = require("express");
const router  = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const SourceDocument  = require("../models/SourceDocument");
const ImportedFile    = require("../models/ImportedFile");
const ArchivalPackage = require("../models/ArchivalPackage");
const {
  archiveDocument,
  restoreDocument,
  scheduleArchival,
  listPackages,
  getRetentionReport,
  evaluateRetention,
} = require("../services/archivalEngine");
const { logAuditWithTraceAsync } = require("../services/auditService");
const logger = require("../utils/logger");

const ADMIN_ROLES = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── GET /api/archival — List archived documents ───────────────────────────────

router.get("/", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { page = 1, limit = 20, entityType = "SourceDocument", category } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const query = {
      instituteName:  req.user.instituteName || "",
      archivalStatus: "ARCHIVED",
    };
    if (category) query["institutionalMetadata.documentCategory"] = category;

    const Model = entityType === "ImportedFile" ? ImportedFile : SourceDocument;
    const [docs, total] = await Promise.all([
      Model.find(query)
        .sort({ "lifecycle.archivedAt": -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select("-fileData -rawData")
        .lean(),
      Model.countDocuments(query),
    ]);

    return res.json({
      success: true,
      data:    docs,
      meta:    { total, page: parseInt(page), limit: parseInt(limit), pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/archival/packages — List packages ───────────────────────────────

router.get("/packages", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { page = 1, limit = 20, entityType, status } = req.query;
    const result = await listPackages(req.user.instituteName || "", {
      page: parseInt(page), limit: parseInt(limit), entityType, status,
    });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/archival/retention-report ───────────────────────────────────────

router.get("/retention-report", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const report = await getRetentionReport(req.user.instituteName || "");
    return res.json({ success: true, data: report });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/archival/packages/:packageId — Package manifest ─────────────────

router.get("/packages/:packageId", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const pkg = await ArchivalPackage.findOne({ packageId: req.params.packageId })
      .select("-binaryData") // Exclude large binary from manifest view
      .lean();

    if (!pkg) return res.status(404).json({ error: "Archival package not found" });

    // Institute scoping
    if (pkg.instituteId && pkg.instituteId !== req.user.instituteName &&
        req.user.role !== "super_admin") {
      return res.status(403).json({ error: "Access denied" });
    }

    return res.json({ success: true, data: pkg });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/archival/:documentId/initiate — Manually archive ───────────────

router.post("/:documentId/initiate", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { documentId } = req.params;
    const { reason = "Manual archival", entityType = "SourceDocument" } = req.body;

    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || req.user.name || "",
      role:          req.user.role,
      instituteName: req.user.instituteName || "",
    };

    const pkg = await archiveDocument(documentId, entityType, actor, reason, { archivalType: "MANUAL" });

    logAuditWithTraceAsync("archival_initiated", req,
      `Manual archival: ${documentId}`, { documentId, entityType, packageId: pkg.packageId, reason }
    );

    return res.json({
      success: true,
      message: "Document archived successfully",
      packageId: pkg.packageId,
      sealedAt:  pkg.sealedAt,
    });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    if (err.statusCode === 409) return res.status(409).json({ error: err.message });
    logger.error("[ArchivalRoute] Archive failed:", { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/archival/packages/:packageId/restore ────────────────────────────

router.post("/packages/:packageId/restore", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      instituteName: req.user.instituteName || "",
    };

    const result = await restoreDocument(req.params.packageId, actor);

    logAuditWithTraceAsync("archival_restored", req,
      `Document restored from package ${req.params.packageId}`,
      { packageId: req.params.packageId, entityType: result.package.entityType }
    );

    return res.json({
      success:  true,
      message:  "Document restored successfully",
      entityId: result.package.entityId,
      entityType: result.package.entityType,
    });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    if (err.statusCode === 409) return res.status(409).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/archival/:documentId/schedule ───────────────────────────────────

router.post("/:documentId/schedule", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { archivalDate } = req.body;
    if (!archivalDate) return res.status(400).json({ error: "archivalDate is required" });

    const actor = {
      userId:        req.user.userId,
      instituteName: req.user.instituteName || "",
    };

    const doc = await scheduleArchival(req.params.documentId, new Date(archivalDate), actor);

    return res.json({
      success:     true,
      message:     `Archival scheduled for ${archivalDate}`,
      documentId:  req.params.documentId,
      archivalDate,
    });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/archival/evaluate-retention — Manual trigger ───────────────────

router.post("/evaluate-retention", authenticateToken, authorizeRoles("super_admin", "university_admin"), async (req, res) => {
  try {
    const { instituteId } = req.body;
    const result = await evaluateRetention(instituteId || null);
    return res.json({ success: true, result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
