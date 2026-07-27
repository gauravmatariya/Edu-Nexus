/**
 * routes/governance.js — Operational governance API.
 *
 * Provides APIs for change request management, deployment changelog,
 * governance policies, and approval workflows.
 *
 * All routes require authentication. Write operations require super_admin or university_admin.
 *
 * Phase 11: Enterprise Governance
 */

const express  = require("express");
const router   = express.Router();
const mongoose = require("mongoose");

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const logger                                = require("../utils/logger");

const ADMIN_ROLES = ["super_admin", "university_admin"];
const ALL_ADMIN   = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── Helpers ───────────────────────────────────────────────────────────────
function getModel(name) { return require(`../models/${name}`); }

// ─────────────────────────────────────────────────────────────────────────────
// CHANGE REQUESTS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/governance/changes — List change requests
router.get("/changes", authenticateToken, authorizeRoles(...ALL_ADMIN), async (req, res) => {
  try {
    const {
      status, type, impact, page = 1, limit = 20,
    } = req.query;

    const query = {};
    if (status) query.status = status;
    if (type)   query.type   = type;
    if (impact) query.impact = impact;

    const skip   = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const ChangeRequest = getModel("ChangeRequest");

    const [records, total] = await Promise.all([
      ChangeRequest.find(query)
        .populate("requestedBy", "name email role")
        .populate("approvedBy",  "name email")
        .sort({ requestedAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean(),
      ChangeRequest.countDocuments(query),
    ]);

    res.json({
      success: true,
      data:    records,
      meta:    { total, page: parseInt(page, 10), limit: parseInt(limit, 10), pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    logger.error("GET /api/governance/changes error", { err: err.message });
    res.status(500).json({ error: "Failed to fetch change requests." });
  }
});

// POST /api/governance/changes — Create change request
router.post("/changes", authenticateToken, authorizeRoles(...ALL_ADMIN), async (req, res) => {
  try {
    const {
      title, description, type, impact = "medium",
      affectedServices = [], rollbackPlan, plannedAt,
      breakingChange = false, requiresDowntime = false,
      validationSteps = [], tags = [],
    } = req.body;

    if (!title || !description || !type) {
      return res.status(400).json({ error: "title, description, and type are required." });
    }

    const ChangeRequest = getModel("ChangeRequest");
    const cr = await ChangeRequest.create({
      title, description, type, impact,
      affectedServices, rollbackPlan,
      plannedAt: plannedAt ? new Date(plannedAt) : undefined,
      breakingChange, requiresDowntime, validationSteps, tags,
      requestedBy: req.user.userId,
      status: "draft",
    });

    logger.info("Change request created", {
      changeRequestId: cr._id,
      type,
      impact,
      userId: req.user.userId,
      traceId: req.traceId,
    });

    res.status(201).json({ success: true, data: cr });
  } catch (err) {
    logger.error("POST /api/governance/changes error", { err: err.message });
    if (err.message.includes("rollback plan")) {
      return res.status(400).json({ error: err.message });
    }
    res.status(500).json({ error: "Failed to create change request." });
  }
});

// PATCH /api/governance/changes/:id — Update change request
router.patch("/changes/:id", authenticateToken, authorizeRoles(...ALL_ADMIN), async (req, res) => {
  try {
    const ChangeRequest = getModel("ChangeRequest");
    const cr = await ChangeRequest.findById(req.params.id);
    if (!cr) return res.status(404).json({ error: "Change request not found." });

    if (["approved", "completed", "cancelled"].includes(cr.status)) {
      return res.status(400).json({ error: `Cannot modify a change request with status '${cr.status}'.` });
    }

    const allowed = ["title", "description", "rollbackPlan", "plannedAt", "notes", "tags", "validationSteps"];
    for (const field of allowed) {
      if (req.body[field] !== undefined) cr[field] = req.body[field];
    }

    await cr.save();
    res.json({ success: true, data: cr });
  } catch (err) {
    logger.error("PATCH /api/governance/changes/:id error", { err: err.message });
    res.status(500).json({ error: "Failed to update change request." });
  }
});

// POST /api/governance/changes/:id/submit — Submit for review
router.post("/changes/:id/submit", authenticateToken, authorizeRoles(...ALL_ADMIN), async (req, res) => {
  try {
    const ChangeRequest = getModel("ChangeRequest");
    const cr = await ChangeRequest.findById(req.params.id);
    if (!cr) return res.status(404).json({ error: "Change request not found." });
    if (cr.status !== "draft") return res.status(400).json({ error: "Only draft requests can be submitted." });

    cr.status = "pending_review";
    await cr.save();

    res.json({ success: true, message: "Change request submitted for review.", data: cr });
  } catch (err) {
    if (err.message.includes("rollback plan")) return res.status(400).json({ error: err.message });
    logger.error("POST /api/governance/changes/:id/submit error", { err: err.message });
    res.status(500).json({ error: "Failed to submit change request." });
  }
});

// POST /api/governance/changes/:id/approve — Approve change request
router.post("/changes/:id/approve", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const ChangeRequest = getModel("ChangeRequest");
    const cr = await ChangeRequest.findById(req.params.id);
    if (!cr) return res.status(404).json({ error: "Change request not found." });
    if (cr.status !== "pending_review") return res.status(400).json({ error: "Only pending_review requests can be approved." });

    cr.status     = "approved";
    cr.approvedBy = req.user.userId;
    cr.approvedAt = new Date();
    await cr.save();

    // Audit log
    const auditService = require("../services/auditService");
    await auditService.log({
      action:     "change_request_approved",
      entityType: "ChangeRequest",
      entityId:   cr._id,
      userId:     req.user.userId,
      traceId:    req.traceId,
      metadata:   { type: cr.type, impact: cr.impact, title: cr.title },
    });

    logger.info("Change request approved", { changeRequestId: cr._id, approvedBy: req.user.userId });
    res.json({ success: true, message: "Change request approved.", data: cr });
  } catch (err) {
    logger.error("POST /api/governance/changes/:id/approve error", { err: err.message });
    res.status(500).json({ error: "Failed to approve change request." });
  }
});

// POST /api/governance/changes/:id/reject — Reject change request
router.post("/changes/:id/reject", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { reason } = req.body;
    const ChangeRequest = getModel("ChangeRequest");
    const cr = await ChangeRequest.findById(req.params.id);
    if (!cr) return res.status(404).json({ error: "Change request not found." });

    cr.status          = "rejected";
    cr.rejectedBy      = req.user.userId;
    cr.rejectedAt      = new Date();
    cr.rejectionReason = reason || "No reason provided";
    await cr.save();

    logger.info("Change request rejected", { changeRequestId: cr._id, rejectedBy: req.user.userId });
    res.json({ success: true, message: "Change request rejected.", data: cr });
  } catch (err) {
    logger.error("POST /api/governance/changes/:id/reject error", { err: err.message });
    res.status(500).json({ error: "Failed to reject change request." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DEPLOYMENT RECORDS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/governance/deployments — Deployment changelog
router.get("/deployments", authenticateToken, authorizeRoles(...ALL_ADMIN), async (req, res) => {
  try {
    const { environment, status, page = 1, limit = 20 } = req.query;
    const query = {};
    if (environment) query.environment = environment;
    if (status)      query.status      = status;

    const DeploymentRecord = getModel("DeploymentRecord");
    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const [records, total] = await Promise.all([
      DeploymentRecord.find(query)
        .sort({ deployedAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean(),
      DeploymentRecord.countDocuments(query),
    ]);

    res.json({
      success: true,
      data:    records,
      meta:    { total, page: parseInt(page, 10), pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    logger.error("GET /api/governance/deployments error", { err: err.message });
    res.status(500).json({ error: "Failed to fetch deployment records." });
  }
});

// POST /api/governance/deployments — Record a deployment (CI/CD integration)
router.post("/deployments", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const {
      sha, version, environment = "production",
      services = [], migrationIds = [], workflowRunId, notes,
    } = req.body;

    if (!sha) return res.status(400).json({ error: "sha is required." });

    const DeploymentRecord = getModel("DeploymentRecord");
    const record = await DeploymentRecord.create({
      sha, version, environment,
      services, migrationIds, workflowRunId, notes,
      deployedBy: req.user.email || req.user.userId,
      status: "deploying",
    });

    res.status(201).json({ success: true, data: record });
  } catch (err) {
    logger.error("POST /api/governance/deployments error", { err: err.message });
    res.status(500).json({ error: "Failed to record deployment." });
  }
});

// PATCH /api/governance/deployments/:id/outcome — Update deployment outcome
router.patch("/deployments/:id/outcome", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const { status, healthCheckResult, healthCheckDetails } = req.body;
    const DeploymentRecord = getModel("DeploymentRecord");
    const record = await DeploymentRecord.findByIdAndUpdate(
      req.params.id,
      { $set: { status, healthCheckResult, healthCheckDetails } },
      { new: true }
    );
    if (!record) return res.status(404).json({ error: "Deployment record not found." });
    res.json({ success: true, data: record });
  } catch (err) {
    logger.error("PATCH /api/governance/deployments/:id/outcome error", { err: err.message });
    res.status(500).json({ error: "Failed to update deployment outcome." });
  }
});

module.exports = router;
