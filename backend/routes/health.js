/**
 * routes/health.js — Production health check endpoints.
 *
 * Step 12: Liveness + Readiness + Provider + AI subsystem health.
 *
 * Endpoints:
 *   GET /health               — Basic liveness (always 200 if process alive)
 *   GET /health/liveness      — Same as above (explicit liveness probe)
 *   GET /health/readiness     — Checks MongoDB + Python AI reachability
 *   GET /health/providers     — Provider health summary (auth required)
 *   GET /health/ai            — Full AI engine subsystem health (auth required)
 *
 * Security:
 *   - /health and /health/liveness are public (needed by Render/cloud health checks)
 *   - /health/readiness is public but returns no sensitive details
 *   - /health/providers and /health/ai require authentication
 *   - No secret values are ever exposed
 *
 * Liveness vs Readiness:
 *   Liveness:  Is the process alive? (restart if not)
 *   Readiness: Can the process serve traffic? (don't route to it if not)
 */

"use strict";

const express   = require("express");
const router    = express.Router();
const mongoose  = require("mongoose");
const axios     = require("axios");

const { env }              = require("../config/env");
const { authenticateToken } = require("../middleware/auth");
const { ProviderRouter }   = require("../agent/providers/ProviderRouter");
const logger               = require("../utils/logger");

// ── GET /health — Basic liveness ──────────────────────────────────────────
// Always returns 200 if the Node process is alive.
// Used by: Render health check, load balancers, Kubernetes liveness probe.
router.get("/", (req, res) => {
  res.status(200).json({
    status:    "ok",
    service:   "edunexus-backend",
    timestamp: new Date().toISOString(),
    version:   process.env.npm_package_version || "1.0.0",
  });
});

// ── GET /health/liveness — Explicit liveness probe ───────────────────────
router.get("/liveness", (req, res) => {
  res.status(200).json({
    status:    "alive",
    uptime_s:  Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ── GET /health/readiness — Readiness probe ───────────────────────────────
// Checks: MongoDB connected, Python AI reachable (with short timeout).
// Returns 503 if not ready to serve traffic.
router.get("/readiness", async (req, res) => {
  const checks = {};
  let ready     = true;

  // ── MongoDB check ────────────────────────────────────────────────────
  const dbState = mongoose.connection.readyState;
  // 1 = connected, 2 = connecting, 0 = disconnected, 3 = disconnecting
  checks.mongodb = {
    status: dbState === 1 ? "connected"
          : dbState === 2 ? "connecting"
          : "disconnected",
    ready:  dbState === 1,
  };
  if (dbState !== 1) ready = false;

  // ── Python AI Engine check ────────────────────────────────────────────
  try {
    const pingUrl = `${env.PYTHON_AI_URL.replace(/\/api.*$/, "")}/health`;
    await axios.get(pingUrl, {
      timeout: 3000,
      headers: { "x-internal-api-key": env.AI_ENGINE_API_KEY },
      validateStatus: (s) => s < 500,
    });
    checks.ai_engine = { status: "reachable", ready: true };
  } catch (err) {
    checks.ai_engine = { status: "unreachable", ready: false };
    // AI unavailable degrades readiness but doesn't kill the process
    // (existing non-AI routes still work)
    logger.warn("[health/readiness] Python AI engine unreachable", {
      error: err.message,
    });
  }

  const statusCode = ready ? 200 : 503;
  res.status(statusCode).json({
    status:    ready ? "ready" : "not_ready",
    timestamp: new Date().toISOString(),
    checks,
  });
});

// ── GET /health/providers — Provider circuit breaker status (auth required) ─
router.get("/providers", authenticateToken, async (req, res) => {
  try {
    const providerHealth = await ProviderRouter.getHealthStatus();

    // Sanitize: never expose API keys, only circuit state and health flag
    const safeHealth = {};
    for (const [name, state] of Object.entries(providerHealth)) {
      safeHealth[name] = {
        healthy:      state.healthy,
        circuitState: state.circuitState,
        model:        state.model,
      };
    }

    res.json({
      status:    "ok",
      providers: safeHealth,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    logger.error("[health/providers] Error getting provider health", { error: err.message });
    res.status(500).json({
      status: "error",
      error:  "Unable to retrieve provider health status",
    });
  }
});

// ── GET /health/ai — Full AI subsystem health (auth required) ─────────────
router.get("/ai", authenticateToken, async (req, res) => {
  const subsystems = {};

  // ── Provider Router ───────────────────────────────────────────────────
  try {
    subsystems.provider_router = await ProviderRouter.getHealthStatus();
  } catch {
    subsystems.provider_router = { status: "unavailable" };
  }

  // ── MongoDB (Agent collections) ────────────────────────────────────────
  subsystems.agent_task_db = {
    status: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  };

  // ── Python AI Engine ───────────────────────────────────────────────────
  try {
    const pingUrl = `${env.PYTHON_AI_URL.replace(/\/api.*$/, "")}/health`;
    const resp = await axios.get(pingUrl, {
      timeout: 5000,
      headers: { "x-internal-api-key": env.AI_ENGINE_API_KEY },
      validateStatus: (s) => s < 500,
    });
    subsystems.python_ai_engine = {
      status:   resp.data?.status || "ok",
      latency:  resp.headers["x-response-time"] || null,
    };
  } catch (err) {
    subsystems.python_ai_engine = { status: "unavailable", error: "Connection failed" };
  }

  // Determine overall health
  const allHealthy = Object.values(subsystems).every(
    s => s.status === "ok" || s.status === "connected"
  );
  const anyDown = Object.values(subsystems).some(
    s => s.status === "unavailable" || s.status === "disconnected"
  );

  const overall = allHealthy ? "healthy" : anyDown ? "degraded" : "degraded";

  res.json({
    status:     overall,
    timestamp:  new Date().toISOString(),
    subsystems,
  });
});

module.exports = router;
