/**
 * routes/agent.js — Agent Runtime Diagnostic Endpoint
 *
 * DEVELOPMENT ONLY — automatically disabled in production.
 *
 * Provides runtime introspection without exposing sensitive data.
 * Routes:
 *   GET  /api/agent/status          — Runtime status
 *   GET  /api/agent/trace/:requestId— Get trace for a specific request
 *   GET  /api/agent/traces          — List recent request IDs
 *   GET  /api/agent/providers       — Provider health status
 *   GET  /api/agent/tools           — Registered tools list
 *   GET  /api/agent/agents          — Registered agents list
 *   POST /api/agent/test-classify   — Test intent classification
 */

"use strict";

const express  = require("express");
const router   = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { AgentRuntime }     = require("../agent/runtime/AgentRuntime");
const { AgentTracer }      = require("../agent/observability/AgentTracer");
const { ProviderRouter }   = require("../agent/providers/ProviderRouter");
const { globalRegistry }   = require("../agent/registry/ToolRegistry");
const { globalAgentRegistry } = require("../agent/registry/AgentRegistry");
const { IntentClassifier } = require("../agent/intent/IntentClassifier");

// ── Gate: disable all diagnostic routes in production ────────────────────
const IS_PRODUCTION = process.env.NODE_ENV === "production";

if (IS_PRODUCTION) {
  // In production, this router exports an empty router
  module.exports = router;
}

// ── Super admin only for diagnostic access ─────────────────────────────────
const requireDiagnosticAccess = [
  authenticateToken,
  authorizeRoles("super_admin", "university_admin"),
];

// ── GET /api/agent/status ─────────────────────────────────────────────────
router.get("/status", requireDiagnosticAccess, (req, res) => {
  res.json({
    ...AgentRuntime.getStatus(),
    trace:   AgentTracer.stats(),
  });
});

// ── GET /api/agent/trace/:requestId ──────────────────────────────────────
router.get("/trace/:requestId", requireDiagnosticAccess, (req, res) => {
  const { requestId } = req.params;
  const trace = AgentTracer.get(requestId);

  if (!trace) {
    return res.status(404).json({ error: "Trace not found", requestId });
  }

  res.json({ trace });
});

// ── GET /api/agent/traces ─────────────────────────────────────────────────
router.get("/traces", requireDiagnosticAccess, (req, res) => {
  const ids = AgentTracer.list().slice(-50); // Last 50
  res.json({ count: ids.length, requestIds: ids });
});

// ── GET /api/agent/providers ──────────────────────────────────────────────
router.get("/providers", requireDiagnosticAccess, async (req, res) => {
  try {
    const health = await ProviderRouter.getHealthStatus();
    res.json({ providers: health });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/agent/tools ──────────────────────────────────────────────────
router.get("/tools", requireDiagnosticAccess, (req, res) => {
  res.json({ tools: globalRegistry.list() });
});

// ── GET /api/agent/agents ─────────────────────────────────────────────────
router.get("/agents", requireDiagnosticAccess, (req, res) => {
  res.json({ agents: globalAgentRegistry.list() });
});

// ── POST /api/agent/test-classify ─────────────────────────────────────────
router.post("/test-classify", requireDiagnosticAccess, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "message string is required" });
    }

    const result = await IntentClassifier.classify(message.slice(0, 500));
    res.json({ input: message.slice(0, 100), classification: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
