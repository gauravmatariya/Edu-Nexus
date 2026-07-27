/**
 * routes/featureFlags.js — Enterprise feature flag management API.
 *
 * Enables staged rollouts, per-institution features, kill switches,
 * and pilot deployments without code deployments.
 *
 * Phase 11: Release Strategy
 */

const express = require("express");
const router  = express.Router();
const { env } = require("../config/env");

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const logger                                = require("../utils/logger");

const SUPER_ADMIN_ROLES = ["super_admin", "university_admin"];

function getModel(name) { return require(`../models/${name}`); }

// ── GET /api/features — List all flags (filtered to user context) ─────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const FeatureFlag = getModel("FeatureFlag");

    // Admin sees all flags; others see only active ones
    const query = ["super_admin", "university_admin", "institute_admin", "admin"].includes(req.user.role)
      ? {}
      : { enabled: true };

    const flags = await FeatureFlag.find(query)
      .select("-history")   // History is verbose — exclude from list
      .sort({ category: 1, name: 1 })
      .lean();

    // Evaluate each flag for the current user
    const FeatureFlagModel = getModel("FeatureFlag");
    const evaluated = flags.map(f => {
      const flagDoc = new FeatureFlagModel(f);
      return {
        ...f,
        enabledForCurrentUser: flagDoc.isEnabledFor(req.user, env.NODE_ENV),
      };
    });

    res.json({ success: true, data: evaluated });
  } catch (err) {
    logger.error("GET /api/features error", { err: err.message });
    res.status(500).json({ error: "Failed to fetch feature flags." });
  }
});

// ── GET /api/features/:name — Check single flag for current user ──────────
router.get("/:name", authenticateToken, async (req, res) => {
  try {
    const FeatureFlag = getModel("FeatureFlag");
    const flag = await FeatureFlag.findOne({ name: req.params.name.toLowerCase() });

    if (!flag) {
      // Unknown flags are always disabled — never throw 404 (prevents feature enumeration)
      return res.json({ success: true, name: req.params.name, enabled: false, reason: "not_found" });
    }

    const isEnabled = flag.isEnabledFor(req.user, env.NODE_ENV);

    res.json({
      success:  true,
      name:     flag.name,
      enabled:  isEnabled,
      category: flag.category,
    });
  } catch (err) {
    logger.error("GET /api/features/:name error", { err: err.message });
    res.status(500).json({ error: "Failed to check feature flag." });
  }
});

// ── POST /api/features — Create new feature flag ──────────────────────────
router.post("/", authenticateToken, authorizeRoles(...SUPER_ADMIN_ROLES), async (req, res) => {
  try {
    const {
      name, displayName, description, enabled = false,
      enabledForInstitutions = [], enabledForRoles = [],
      rolloutPercentage = 0, enabledInEnvironments,
      expiresAt, category = "feature", tags = [],
    } = req.body;

    if (!name || !displayName || !description) {
      return res.status(400).json({ error: "name, displayName, and description are required." });
    }

    const FeatureFlag = getModel("FeatureFlag");
    const flag = await FeatureFlag.create({
      name: name.toLowerCase().replace(/\s+/g, "_"),
      displayName, description, enabled,
      enabledForInstitutions, enabledForRoles,
      rolloutPercentage, category, tags,
      enabledInEnvironments: enabledInEnvironments || ["production", "staging", "development"],
      expiresAt: expiresAt ? new Date(expiresAt) : undefined,
      createdBy: req.user.userId,
      history: [{
        changedBy: req.user.userId,
        field:     "created",
        newValue:  { enabled, rolloutPercentage },
        reason:    "Initial creation",
      }],
    });

    logger.info("Feature flag created", {
      name:      flag.name,
      createdBy: req.user.userId,
      traceId:   req.traceId,
    });

    res.status(201).json({ success: true, data: flag });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "A feature flag with this name already exists." });
    logger.error("POST /api/features error", { err: err.message });
    res.status(500).json({ error: "Failed to create feature flag." });
  }
});

// ── PATCH /api/features/:name — Update flag configuration ─────────────────
router.patch("/:name", authenticateToken, authorizeRoles(...SUPER_ADMIN_ROLES), async (req, res) => {
  try {
    const FeatureFlag = getModel("FeatureFlag");
    const flag = await FeatureFlag.findOne({ name: req.params.name.toLowerCase() });
    if (!flag) return res.status(404).json({ error: "Feature flag not found." });

    const updatable = [
      "enabled", "enabledForInstitutions", "enabledForRoles",
      "rolloutPercentage", "description", "displayName",
      "expiresAt", "enabledInEnvironments", "tags",
    ];

    const historyEntries = [];
    for (const field of updatable) {
      if (req.body[field] !== undefined && String(flag[field]) !== String(req.body[field])) {
        historyEntries.push({
          changedBy: req.user.userId,
          field,
          oldValue: flag[field],
          newValue: req.body[field],
          reason:   req.body.reason || "Configuration update",
        });
        flag[field] = req.body[field];
      }
    }

    flag.modifiedBy = req.user.userId;
    flag.history.push(...historyEntries);
    await flag.save();

    logger.info("Feature flag updated", {
      name:   flag.name,
      fields: historyEntries.map(h => h.field),
      userId: req.user.userId,
    });

    res.json({ success: true, data: flag });
  } catch (err) {
    logger.error("PATCH /api/features/:name error", { err: err.message });
    res.status(500).json({ error: "Failed to update feature flag." });
  }
});

// ── DELETE /api/features/:name — Disable and archive flag ─────────────────
router.delete("/:name", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const FeatureFlag = getModel("FeatureFlag");
    const flag = await FeatureFlag.findOne({ name: req.params.name.toLowerCase() });
    if (!flag) return res.status(404).json({ error: "Feature flag not found." });

    // Soft delete: disable and set expiry to now
    flag.enabled           = false;
    flag.rolloutPercentage = 0;
    flag.expiresAt         = new Date();
    flag.history.push({
      changedBy: req.user.userId,
      field:     "deleted",
      newValue:  { enabled: false },
      reason:    req.body.reason || "Flag archived",
    });
    await flag.save();

    logger.info("Feature flag archived", { name: flag.name, userId: req.user.userId });
    res.json({ success: true, message: "Feature flag archived." });
  } catch (err) {
    logger.error("DELETE /api/features/:name error", { err: err.message });
    res.status(500).json({ error: "Failed to archive feature flag." });
  }
});

module.exports = router;
