/**
 * ai/routes/copilotRoutes.js
 *
 * AI Copilot Express Router.
 *
 * IMPORTANT: This router is NOT mounted in server.js.
 * No routes are publicly accessible until an approved phase defines the
 * full API contract, authentication checks, RBAC rules, data retention
 * policy, rate limits, and audit requirements.
 *
 * Currently exposed endpoints (internal use / monitoring only):
 *   GET /health     — AI module health status
 *   GET /version    — AI module version info
 *   GET /diagnostics — Full AI module diagnostics snapshot
 *   GET /capabilities — Discovered AI capabilities and their enabled state
 */

"use strict";

const express = require("express");

const { verifyCopilotAccess }  = require("../middlewares/AIPermissions");
const { performanceMonitor }   = require("../middlewares/PerformanceMonitor");
const { copilotErrorHandler }  = require("../middlewares/CopilotErrorHandler");
const { validateRequestSize }  = require("../middlewares/RequestValidator");

const { healthCollector, HEALTH_STATUS } = require("../utils/HealthCollector");
const { diagnostics }                    = require("../utils/Diagnostics");
const { versionManager }                 = require("../core/VersionManager");
const { featureDiscovery }               = require("../core/FeatureDiscovery");
const { lifecycleManager }               = require("../core/LifecycleManager");

const router = express.Router();

// ── Global middleware for all AI routes ───────────────────────────────────
router.use(performanceMonitor);
router.use(validateRequestSize);

// ── Health check ─────────────────────────────────────────────────────────
// NOTE: Health is intentionally NOT gated by verifyCopilotAccess so that
// infrastructure monitoring can reach it even when AI is disabled.
router.get("/health", async (req, res) => {
  try {
    const health = await healthCollector.collect();
    const statusCode = health.status === HEALTH_STATUS.UNHEALTHY ? 503 : 200;
    res.status(statusCode).json({
      status:    health.status,
      module:    "ai-naac-copilot",
      lifecycle: lifecycleManager.status().state,
      components: health.components,
      checkedAt:  health.checkedAt,
    });
  } catch (err) {
    res.status(500).json({ status: "error", message: "Health check failed" });
  }
});

// ── Version info ──────────────────────────────────────────────────────────
router.get("/version", (req, res) => {
  res.json({
    success: true,
    version: versionManager.snapshot(),
  });
});

// ── Capabilities ──────────────────────────────────────────────────────────
router.get("/capabilities", (req, res) => {
  featureDiscovery.discover();
  res.json({
    success:      true,
    capabilities: featureDiscovery.summary(),
  });
});

// ── Diagnostics ───────────────────────────────────────────────────────────
// TODO: Gate this behind an admin-only check in a future phase.
router.get("/diagnostics", async (req, res) => {
  try {
    const snap   = diagnostics.snapshot();
    const health = await diagnostics.healthSnapshot();
    res.json({ success: true, diagnostics: snap, health });
  } catch (err) {
    res.status(500).json({ success: false, message: "Diagnostics collection failed" });
  }
});

// ── Future AI routes ──────────────────────────────────────────────────────
// TODO: Mount no functional AI routes until an approved phase defines
// API, auth, RBAC, data retention, rate limits, and audit rules.
//
// When ready, apply verifyCopilotAccess to all functional routes:
//   router.use(verifyCopilotAccess);
//   router.post('/chat', validateChatRequest, CopilotController.chat);

// ── Error handler ─────────────────────────────────────────────────────────
router.use(copilotErrorHandler);

module.exports = router;
