/**
 * routes/onboarding.js — Institutional onboarding API.
 *
 * Provides guided configuration for new universities — from initial setup
 * through academic structure, accreditation frameworks, and activation —
 * without requiring source code modifications.
 *
 * Phase 11: Institutional Onboarding
 */

const express = require("express");
const router  = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const logger                                = require("../utils/logger");
const auditService                          = require("../services/auditService");

const ADMIN_ROLES   = ["super_admin", "university_admin"];
const ALL_ADMINS    = ["super_admin", "university_admin", "institute_admin", "admin"];

function getModel(name) { return require(`../models/${name}`); }

// ── GET /api/onboarding/institutions — List all institutions ──────────────
router.get(
  "/institutions",
  authenticateToken,
  authorizeRoles(...ALL_ADMINS),
  async (req, res) => {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      const query = {};
      if (status) query.onboardingStatus = status;

      // Non-super admins only see their own institution
      if (!["super_admin", "university_admin"].includes(req.user.role)) {
        query.institutionId = req.user.instituteName;
      }

      const InstitutionConfig = getModel("InstitutionConfig");
      const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

      const [records, total] = await Promise.all([
        InstitutionConfig.find(query)
          .select("-departments -customRoles")  // Exclude verbose fields from list
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(parseInt(limit, 10))
          .lean(),
        InstitutionConfig.countDocuments(query),
      ]);

      res.json({
        success: true,
        data:    records,
        meta:    { total, page: parseInt(page, 10), pages: Math.ceil(total / limit) },
      });
    } catch (err) {
      logger.error("GET /api/onboarding/institutions error", { err: err.message });
      res.status(500).json({ error: "Failed to fetch institutions." });
    }
  }
);

// ── POST /api/onboarding/institutions — Create institution ────────────────
router.post(
  "/institutions",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const { institutionId, displayName, shortName, country, timezone } = req.body;

      if (!institutionId || !displayName) {
        return res.status(400).json({ error: "institutionId and displayName are required." });
      }

      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.create({
        institutionId: institutionId.toLowerCase().replace(/\s+/g, "-"),
        displayName, shortName, country, timezone,
        onboardingStatus: "in_progress",
        onboardingStep:   1,
        onboardedBy:      req.user.userId,
      });

      await auditService.log({
        action:     "institution_created",
        entityType: "InstitutionConfig",
        entityId:   institution._id,
        userId:     req.user.userId,
        traceId:    req.traceId,
        metadata:   { institutionId: institution.institutionId, displayName },
      });

      logger.info("Institution created", { institutionId: institution.institutionId, createdBy: req.user.userId });
      res.status(201).json({ success: true, data: institution });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: "An institution with this ID already exists." });
      logger.error("POST /api/onboarding/institutions error", { err: err.message });
      res.status(500).json({ error: "Failed to create institution." });
    }
  }
);

// ── GET /api/onboarding/institutions/:id — Get institution config ─────────
router.get(
  "/institutions/:id",
  authenticateToken,
  authorizeRoles(...ALL_ADMINS),
  async (req, res) => {
    try {
      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.findOne({ institutionId: req.params.id }).lean();
      if (!institution) return res.status(404).json({ error: "Institution not found." });
      res.json({ success: true, data: institution });
    } catch (err) {
      logger.error("GET /api/onboarding/institutions/:id error", { err: err.message });
      res.status(500).json({ error: "Failed to fetch institution." });
    }
  }
);

// ── PATCH /api/onboarding/institutions/:id — Update institution config ────
router.patch(
  "/institutions/:id",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.findOne({ institutionId: req.params.id });
      if (!institution) return res.status(404).json({ error: "Institution not found." });

      if (institution.onboardingStatus === "suspended") {
        return res.status(400).json({ error: "Cannot modify a suspended institution." });
      }

      const updatable = [
        "displayName", "shortName", "logoUrl", "websiteUrl",
        "primaryColor", "secondaryColor", "country", "timezone",
        "departments", "programTypes", "degreeTypes",
        "academicCalendar", "accreditationFrameworks",
        "documentCategories", "namingConventions", "policies",
        "customRoles", "onboardingStep", "onboardingCompletedSteps",
      ];

      for (const field of updatable) {
        if (req.body[field] !== undefined) institution[field] = req.body[field];
      }

      await institution.save();
      logger.info("Institution updated", { institutionId: req.params.id, updatedBy: req.user.userId });
      res.json({ success: true, data: institution });
    } catch (err) {
      logger.error("PATCH /api/onboarding/institutions/:id error", { err: err.message });
      res.status(500).json({ error: "Failed to update institution." });
    }
  }
);

// ── POST /api/onboarding/institutions/:id/departments — Bulk import depts ─
router.post(
  "/institutions/:id/departments",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const { departments } = req.body;
      if (!Array.isArray(departments) || !departments.length) {
        return res.status(400).json({ error: "departments array is required." });
      }

      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.findOne({ institutionId: req.params.id });
      if (!institution) return res.status(404).json({ error: "Institution not found." });

      // Validate each department has required fields
      const valid = departments.every(d => d.id && d.name);
      if (!valid) return res.status(400).json({ error: "Each department must have id and name." });

      // Merge (don't overwrite existing)
      const existingIds = new Set(institution.departments.map(d => d.id));
      const newDepts    = departments.filter(d => !existingIds.has(d.id));
      institution.departments.push(...newDepts);
      await institution.save();

      res.json({
        success: true,
        message: `${newDepts.length} departments added (${departments.length - newDepts.length} skipped as duplicates).`,
        total:   institution.departments.length,
      });
    } catch (err) {
      logger.error("POST /api/onboarding/institutions/:id/departments error", { err: err.message });
      res.status(500).json({ error: "Failed to import departments." });
    }
  }
);

// ── POST /api/onboarding/institutions/:id/validate — Validate completeness ─
router.post(
  "/institutions/:id/validate",
  authenticateToken,
  authorizeRoles(...ALL_ADMINS),
  async (req, res) => {
    try {
      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.findOne({ institutionId: req.params.id }).lean();
      if (!institution) return res.status(404).json({ error: "Institution not found." });

      const issues = [];
      const warnings = [];

      // Required fields
      if (!institution.displayName)  issues.push("displayName is required");
      if (!institution.departments?.length) issues.push("At least one department is required");
      if (!institution.programTypes?.length) warnings.push("No program types defined");
      if (!institution.accreditationFrameworks?.length) warnings.push("No accreditation frameworks configured");
      if (!institution.academicCalendar?.yearType) warnings.push("Academic calendar not configured");
      if (!institution.policies) warnings.push("Operational policies not configured");

      const isValid = issues.length === 0;

      res.json({
        success:  isValid,
        valid:    isValid,
        issues,
        warnings,
        completeness: Math.round(((6 - issues.length - warnings.length * 0.5) / 6) * 100),
      });
    } catch (err) {
      logger.error("POST /api/onboarding/institutions/:id/validate error", { err: err.message });
      res.status(500).json({ error: "Validation failed." });
    }
  }
);

// ── POST /api/onboarding/institutions/:id/activate — Activate institution ─
router.post(
  "/institutions/:id/activate",
  authenticateToken,
  authorizeRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const InstitutionConfig = getModel("InstitutionConfig");
      const institution = await InstitutionConfig.findOne({ institutionId: req.params.id });
      if (!institution) return res.status(404).json({ error: "Institution not found." });

      if (institution.onboardingStatus === "active") {
        return res.status(400).json({ error: "Institution is already active." });
      }

      // Validate before activation
      const issues = [];
      if (!institution.displayName)        issues.push("displayName");
      if (!institution.departments?.length) issues.push("departments");

      if (issues.length) {
        return res.status(400).json({
          error:  "Cannot activate: required configuration missing.",
          fields: issues,
        });
      }

      institution.onboardingStatus = "active";
      institution.activatedBy      = req.user.userId;
      institution.activatedAt      = new Date();
      institution.onboardedAt      = institution.onboardedAt || new Date();
      await institution.save();

      await auditService.log({
        action:     "institution_activated",
        entityType: "InstitutionConfig",
        entityId:   institution._id,
        userId:     req.user.userId,
        traceId:    req.traceId,
        metadata:   { institutionId: institution.institutionId },
      });

      logger.info("Institution activated", { institutionId: req.params.id, activatedBy: req.user.userId });
      res.json({ success: true, message: "Institution activated successfully.", data: institution });
    } catch (err) {
      logger.error("POST /api/onboarding/institutions/:id/activate error", { err: err.message });
      res.status(500).json({ error: "Failed to activate institution." });
    }
  }
);

// ── GET /api/onboarding/checklist/:id — Onboarding progress ───────────────
router.get(
  "/checklist/:id",
  authenticateToken,
  authorizeRoles(...ALL_ADMINS),
  async (req, res) => {
    try {
      const InstitutionConfig = getModel("InstitutionConfig");
      const i = await InstitutionConfig.findOne({ institutionId: req.params.id }).lean();
      if (!i) return res.status(404).json({ error: "Institution not found." });

      const steps = [
        { step: 1, label: "Basic Information",        complete: !!(i.displayName && i.country) },
        { step: 2, label: "Academic Structure",        complete: !!(i.departments?.length && i.programTypes?.length) },
        { step: 3, label: "Accreditation Frameworks",  complete: !!(i.accreditationFrameworks?.length) },
        { step: 4, label: "User Roles & Permissions",  complete: !!(i.customRoles?.length || true) },  // Optional
        { step: 5, label: "Document & Naming Standards", complete: !!(i.documentCategories?.length) },
        { step: 6, label: "Activation",                complete: i.onboardingStatus === "active" },
      ];

      const completedCount = steps.filter(s => s.complete).length;

      res.json({
        success:      true,
        institutionId: req.params.id,
        displayName:   i.displayName,
        status:        i.onboardingStatus,
        steps,
        progress:      Math.round((completedCount / steps.length) * 100),
        readyToActivate: steps.slice(0, 5).every(s => s.complete),
      });
    } catch (err) {
      logger.error("GET /api/onboarding/checklist/:id error", { err: err.message });
      res.status(500).json({ error: "Failed to fetch onboarding checklist." });
    }
  }
);

// ── GET /api/onboarding/frameworks — Accreditation frameworks catalog ─────
router.get(
  "/frameworks",
  authenticateToken,
  async (req, res) => {
    try {
      const catalog = require("../config/accreditation/frameworks-catalog.json");
      const { region } = req.query;

      const frameworks = region
        ? catalog.filter(f => f.region === region)
        : catalog;

      res.json({ success: true, data: frameworks });
    } catch (err) {
      logger.error("GET /api/onboarding/frameworks error", { err: err.message });
      res.status(500).json({ error: "Failed to fetch frameworks catalog." });
    }
  }
);

module.exports = router;
