/**
 * services/anomalyDetector.js — Real-time anomaly detection for operational monitoring.
 *
 * Uses sliding-window statistical analysis to detect:
 *   - Sudden API latency spikes (>N sigma above rolling mean)
 *   - Error rate threshold breaches
 *   - AI processing degradation
 *   - Queue depth anomalies
 *
 * Emits anomaly events that trigger admin notifications via NotificationService.
 *
 * Phase 11: Enterprise Operational Monitoring
 */

const logger              = require("../utils/logger");
const metrics             = require("../config/metrics");
const { env }             = require("../config/env");

// ── Configuration (overridable via env vars) ──────────────────────────────
const CONFIG = {
  WINDOW_SIZE_MINUTES:     parseInt(process.env.ANOMALY_WINDOW_MINUTES || "5", 10),
  SIGMA_THRESHOLD:         parseFloat(process.env.ANOMALY_LATENCY_SIGMA_THRESHOLD || "3"),
  ERROR_RATE_THRESHOLD:    parseFloat(process.env.ANOMALY_ERROR_RATE_THRESHOLD || "0.05"),   // 5%
  QUEUE_DEPTH_MULTIPLIER:  parseFloat(process.env.ANOMALY_QUEUE_DEPTH_MULTIPLIER || "2"),
  AI_LATENCY_MULTIPLIER:   parseFloat(process.env.ANOMALY_AI_LATENCY_MULTIPLIER || "1.5"),
  COOLDOWN_MS:             parseInt(process.env.ANOMALY_COOLDOWN_MS || "300000", 10),  // 5 min
  ENABLED:                 process.env.ANOMALY_DETECTION_ENABLED !== "false",
};

// ── Internal state ────────────────────────────────────────────────────────
const _windows = {
  latency:   [],   // [{ ts, value }]
  errors:    [],   // [{ ts, isError }]
  queueDepth: [],  // [{ ts, value }]
  aiLatency:  [],  // [{ ts, value }]
};

const _lastAlerted = {};   // anomalyType → timestamp (cooldown tracking)

// ── Statistical helpers ───────────────────────────────────────────────────
function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stddev(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  const variance = values.reduce((acc, v) => acc + Math.pow(v - m, 2), 0) / values.length;
  return Math.sqrt(variance);
}

function pruneOldEntries(window, windowMs = CONFIG.WINDOW_SIZE_MINUTES * 60_000) {
  const cutoff = Date.now() - windowMs;
  return window.filter(e => e.ts >= cutoff);
}

// ── Cooldown gate ─────────────────────────────────────────────────────────
function isOnCooldown(type) {
  const last = _lastAlerted[type];
  if (!last) return false;
  return (Date.now() - last) < CONFIG.COOLDOWN_MS;
}

function markAlerted(type) {
  _lastAlerted[type] = Date.now();
}

// ── Anomaly dispatch ──────────────────────────────────────────────────────
async function dispatchAnomaly(type, message, data = {}) {
  if (isOnCooldown(type)) {
    logger.debug("Anomaly on cooldown, suppressing", { type });
    return;
  }
  markAlerted(type);

  logger.warn("⚠️  Anomaly detected", { anomalyType: type, message, ...data });
  metrics.inc("anomalies_detected");

  // Try to send admin notification (best-effort)
  try {
    const notificationService = require("./notificationService");
    await notificationService.createSystemNotification({
      type:     "anomaly_alert",
      severity: "warning",
      title:    `Anomaly Detected: ${type}`,
      message,
      metadata: data,
    });
  } catch (err) {
    logger.warn("Failed to send anomaly notification", { err: err.message });
  }
}

// ── Record observations (called from observability middleware) ─────────────
function recordLatency(ms) {
  if (!CONFIG.ENABLED) return;
  _windows.latency.push({ ts: Date.now(), value: ms });
  _windows.latency = pruneOldEntries(_windows.latency);
}

function recordRequest(isError) {
  if (!CONFIG.ENABLED) return;
  _windows.errors.push({ ts: Date.now(), isError: !!isError });
  _windows.errors = pruneOldEntries(_windows.errors);
}

function recordQueueDepth(depth) {
  if (!CONFIG.ENABLED) return;
  _windows.queueDepth.push({ ts: Date.now(), value: depth });
  _windows.queueDepth = pruneOldEntries(_windows.queueDepth);
}

function recordAiLatency(ms) {
  if (!CONFIG.ENABLED) return;
  _windows.aiLatency.push({ ts: Date.now(), value: ms });
  _windows.aiLatency = pruneOldEntries(_windows.aiLatency);
}

// ── Evaluation logic ──────────────────────────────────────────────────────
async function evaluate() {
  if (!CONFIG.ENABLED) return;

  // ── 1. Latency spike detection ─────────────────────────────────────────
  if (_windows.latency.length >= 10) {
    const values  = _windows.latency.map(e => e.value);
    const recentN = values.slice(-5);
    const baseline = values.slice(0, -5);

    if (baseline.length >= 5) {
      const baselineMean = mean(baseline);
      const baselineSd   = stddev(baseline);
      const recentMean   = mean(recentN);
      const threshold    = baselineMean + CONFIG.SIGMA_THRESHOLD * Math.max(baselineSd, 50);

      if (recentMean > threshold) {
        await dispatchAnomaly(
          "latency_spike",
          `API latency spiked to ${Math.round(recentMean)}ms (baseline: ${Math.round(baselineMean)}ms)`,
          { recentMean, baselineMean, baselineSd, threshold, sigmaThreshold: CONFIG.SIGMA_THRESHOLD }
        );
      }
    }
  }

  // ── 2. Error rate check ────────────────────────────────────────────────
  if (_windows.errors.length >= 20) {
    const total  = _windows.errors.length;
    const errors = _windows.errors.filter(e => e.isError).length;
    const errorRate = errors / total;

    if (errorRate > CONFIG.ERROR_RATE_THRESHOLD) {
      await dispatchAnomaly(
        "high_error_rate",
        `Error rate is ${(errorRate * 100).toFixed(1)}% in the last ${CONFIG.WINDOW_SIZE_MINUTES} minutes`,
        { errorRate, total, errors, threshold: CONFIG.ERROR_RATE_THRESHOLD }
      );
    }
  }

  // ── 3. Queue depth anomaly ─────────────────────────────────────────────
  if (_windows.queueDepth.length >= 5) {
    const values     = _windows.queueDepth.map(e => e.value);
    const avgDepth   = mean(values.slice(0, -2));
    const recentDepth = mean(values.slice(-2));

    if (avgDepth > 0 && recentDepth > avgDepth * CONFIG.QUEUE_DEPTH_MULTIPLIER) {
      await dispatchAnomaly(
        "queue_depth_spike",
        `Processing queue depth spiked to ${Math.round(recentDepth)} (avg: ${Math.round(avgDepth)})`,
        { recentDepth, avgDepth, multiplier: CONFIG.QUEUE_DEPTH_MULTIPLIER }
      );
    }
  }

  // ── 4. AI latency degradation ─────────────────────────────────────────
  if (_windows.aiLatency.length >= 6) {
    const values  = _windows.aiLatency.map(e => e.value);
    const baseline = mean(values.slice(0, -3));
    const recent   = mean(values.slice(-3));

    if (baseline > 0 && recent > baseline * CONFIG.AI_LATENCY_MULTIPLIER) {
      await dispatchAnomaly(
        "ai_latency_degradation",
        `AI processing latency increased ${((recent / baseline - 1) * 100).toFixed(0)}% above baseline`,
        { recent, baseline, multiplier: CONFIG.AI_LATENCY_MULTIPLIER }
      );
    }
  }
}

// ── Start periodic evaluation (every 60 seconds) ──────────────────────────
let _evaluationInterval = null;

function startDetector() {
  if (_evaluationInterval) return;  // Already running
  if (!CONFIG.ENABLED) {
    logger.info("Anomaly detector disabled via ANOMALY_DETECTION_ENABLED=false");
    return;
  }

  _evaluationInterval = setInterval(async () => {
    try {
      await evaluate();
    } catch (err) {
      logger.error("Anomaly detector evaluation error", { err: err.message });
    }
  }, 60_000);

  _evaluationInterval.unref?.();
  logger.info("✅ Anomaly detector started", {
    windowMinutes: CONFIG.WINDOW_SIZE_MINUTES,
    sigmaThreshold: CONFIG.SIGMA_THRESHOLD,
    errorRateThreshold: CONFIG.ERROR_RATE_THRESHOLD,
  });
}

function stopDetector() {
  if (_evaluationInterval) {
    clearInterval(_evaluationInterval);
    _evaluationInterval = null;
  }
}

// ── Diagnostics snapshot ──────────────────────────────────────────────────
function getSnapshot() {
  return {
    enabled: CONFIG.ENABLED,
    config:  CONFIG,
    windows: {
      latency:    { samples: _windows.latency.length, avg: mean(_windows.latency.map(e => e.value)) },
      errors:     { samples: _windows.errors.length,  rate: _windows.errors.length ? _windows.errors.filter(e => e.isError).length / _windows.errors.length : 0 },
      queueDepth: { samples: _windows.queueDepth.length, avg: mean(_windows.queueDepth.map(e => e.value)) },
      aiLatency:  { samples: _windows.aiLatency.length, avg: mean(_windows.aiLatency.map(e => e.value)) },
    },
    lastAlerted: _lastAlerted,
  };
}

module.exports = {
  startDetector,
  stopDetector,
  recordLatency,
  recordRequest,
  recordQueueDepth,
  recordAiLatency,
  getSnapshot,
  evaluate,   // Exported for testing
};
