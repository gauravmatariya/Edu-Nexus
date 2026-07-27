/**
 * routes/healthDashboard.js — Comprehensive system health dashboard API.
 *
 * GET /api/health/dashboard — Full operational health snapshot:
 *   - DB state + latency
 *   - Queue worker status
 *   - AI backend reachability
 *   - Background service states
 *   - Circuit breaker states
 *   - Storage utilization
 *   - Recent error rate
 *   - Active sessions
 *   - Process memory / CPU
 *   - Anomaly detector status
 *
 * Accessible to all admin roles. Designed for operational dashboards.
 *
 * Phase 11: Operational Monitoring
 */

const express  = require("express");
const router   = express.Router();
const mongoose = require("mongoose");
const axios    = require("axios");
const fs       = require("fs");
const path     = require("path");
const os       = require("os");

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const metrics                               = require("../config/metrics");
const logger                                = require("../utils/logger");
const { env }                               = require("../config/env");

const ADMIN_ROLES = ["super_admin", "university_admin", "institute_admin", "admin"];

// ── Helpers ───────────────────────────────────────────────────────────────
async function checkAiBackend(timeoutMs = 5000) {
  try {
    const start = Date.now();
    const res = await axios.get(`${env.PYTHON_AI_URL || "http://localhost:8000/api/v1"}/health`, {
      timeout: timeoutMs,
    });
    return { status: "reachable", latencyMs: Date.now() - start, code: res.status };
  } catch (err) {
    return { status: "unreachable", error: err.message };
  }
}

function getDirSizeMb(dirPath) {
  let totalBytes = 0;
  try {
    if (!fs.existsSync(dirPath)) return 0;
    const walkDir = (d) => {
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, e.name);
          if (e.isDirectory()) walkDir(full);
          else { try { totalBytes += fs.statSync(full).size; } catch {} }
        }
      } catch {}
    };
    walkDir(dirPath);
  } catch {}
  return Math.round(totalBytes / (1024 * 1024));
}

// ── GET /api/health/dashboard ─────────────────────────────────────────────
router.get("/dashboard", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  const startTime = Date.now();

  // Run all checks concurrently (best-effort — each has its own try/catch)
  const [dbCheck, aiCheck, queueCheck, anomalyCheck] = await Promise.all([

    // DB health
    (async () => {
      const state = mongoose.connection.readyState;
      const stateMap = { 0: "disconnected", 1: "connected", 2: "connecting", 3: "disconnecting" };
      let pingMs = null;
      try {
        const pingStart = Date.now();
        await mongoose.connection.db.command({ ping: 1 });
        pingMs = Date.now() - pingStart;
      } catch {}
      return { state: stateMap[state] || "unknown", pingMs, ok: state === 1 };
    })(),

    // AI Backend health
    checkAiBackend(5000),

    // Queue state
    (async () => {
      try {
        const ProcessingJob = require("../models/ProcessingJob");
        const [pending, processing, failed] = await Promise.all([
          ProcessingJob.countDocuments({ status: "pending" }).maxTimeMS(3000),
          ProcessingJob.countDocuments({ status: "processing" }).maxTimeMS(3000),
          ProcessingJob.countDocuments({ status: "failed",
            updatedAt: { $gt: new Date(Date.now() - 60 * 60 * 1000) } }).maxTimeMS(3000),
        ]);
        return { pending, processing, recentFailed: failed };
      } catch (err) {
        return { error: err.message };
      }
    })(),

    // Anomaly detector snapshot
    (async () => {
      try {
        const anomalyDetector = require("../services/anomalyDetector");
        return anomalyDetector.getSnapshot();
      } catch {
        return { enabled: false };
      }
    })(),
  ]);

  // Circuit breaker states
  let circuitBreakers = {};
  try {
    const { getAllBreakerStates } = require("../utils/circuitBreaker");
    circuitBreakers = getAllBreakerStates();
  } catch {}

  // Storage
  const uploadsDir = path.join(__dirname, "../uploads");
  const backupsDir = path.join(__dirname, "../backups");
  const storage = {
    uploadsMb:   getDirSizeMb(uploadsDir),
    backupsMb:   getDirSizeMb(backupsDir),
    limitMb:     parseInt(process.env.STORAGE_LIMIT_MB || "5000", 10),
  };
  storage.usagePct = Math.round((storage.uploadsMb / storage.limitMb) * 100);

  // Process resources
  const mem     = process.memoryUsage();
  const process_info = {
    uptimeSec:       Math.round(process.uptime()),
    heapUsedMb:      Math.round(mem.heapUsed / 1024 / 1024),
    heapTotalMb:     Math.round(mem.heapTotal / 1024 / 1024),
    rssMb:           Math.round(mem.rss / 1024 / 1024),
    externalMb:      Math.round(mem.external / 1024 / 1024),
    platform:        process.platform,
    nodeVersion:     process.version,
    cpuCount:        os.cpus().length,
    loadAvg:         os.loadavg(),
  };

  // Overall health status
  const isHealthy   = dbCheck.ok && aiCheck.status === "reachable";
  const isDegraded  = dbCheck.ok && aiCheck.status !== "reachable";
  const overallStatus = !dbCheck.ok ? "unhealthy" : isDegraded ? "degraded" : "healthy";

  const metricsSnapshot = metrics.snapshot();

  const dashboard = {
    status:          overallStatus,
    evaluatedAt:     new Date().toISOString(),
    evaluationMs:    Date.now() - startTime,

    database:        dbCheck,
    aiBackend:       aiCheck,
    queue:           queueCheck,
    circuitBreakers,
    storage,
    process:         process_info,
    anomalyDetector: anomalyCheck,
    metrics:         metricsSnapshot,

    summary: {
      dbConnected:      dbCheck.ok,
      aiReachable:      aiCheck.status === "reachable",
      queueDepth:       (queueCheck.pending || 0) + (queueCheck.processing || 0),
      recentErrors:     metricsSnapshot.errors_total || 0,
      storageWarning:   storage.usagePct >= 75,
      anomalyDetection: anomalyCheck.enabled,
    },
  };

  const statusCode = overallStatus === "unhealthy" ? 503 : 200;
  res.status(statusCode).json({ success: true, data: dashboard });
});

// ── GET /api/health/services — Individual service status ──────────────────
router.get("/services", authenticateToken, authorizeRoles(...ADMIN_ROLES), async (req, res) => {
  const services = [];

  // Backend
  services.push({
    name:    "Backend API",
    status:  "operational",
    uptime:  Math.round(process.uptime()),
    version: process.env.npm_package_version || "1.0.0",
  });

  // Database
  const dbState = mongoose.connection.readyState;
  services.push({
    name:   "MongoDB",
    status: dbState === 1 ? "operational" : "down",
    state:  ["disconnected", "connected", "connecting", "disconnecting"][dbState] || "unknown",
  });

  // AI Backend
  const ai = await checkAiBackend(4000);
  services.push({
    name:      "AI Backend",
    status:    ai.status === "reachable" ? "operational" : "down",
    latencyMs: ai.latencyMs,
    error:     ai.error,
  });

  res.json({ success: true, data: services });
});

module.exports = router;
