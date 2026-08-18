/**
 * agent/providers/ProviderHealthMonitor.js — Provider health state tracking.
 *
 * Step 12: Richer provider health beyond circuit breaker state.
 *
 * Health States:
 *   HEALTHY       — Provider working normally
 *   DEGRADED      — Provider working but with elevated errors/latency
 *   RATE_LIMITED  — Provider returning 429s; backing off
 *   UNAVAILABLE   — Provider unreachable / circuit open
 *   DISABLED      — Explicitly disabled in configuration
 *
 * Per-provider tracking:
 *   last_success        — Timestamp of last successful call
 *   last_failure        — Timestamp of last failed call
 *   failure_count       — Consecutive failures since last success
 *   total_requests      — Lifetime request count
 *   rate_limit_until    — Backoff cooldown until timestamp
 *   avg_latency_ms      — Rolling 10-request average latency
 *   model               — Currently configured model name
 *
 * Usage:
 *   const monitor = ProviderHealthMonitor.getInstance();
 *   monitor.recordSuccess("groq", latencyMs);
 *   monitor.recordFailure("groq", error);
 *   monitor.getHealth("groq");     // → { state, ... }
 *   monitor.getHealthSummary();   // → all providers
 */

"use strict";

const logger = require("../../utils/logger");

// ── Health state enum ─────────────────────────────────────────────────────
const HEALTH_STATE = Object.freeze({
  HEALTHY:      "HEALTHY",
  DEGRADED:     "DEGRADED",
  RATE_LIMITED: "RATE_LIMITED",
  UNAVAILABLE:  "UNAVAILABLE",
  DISABLED:     "DISABLED",
});

// ── Thresholds ─────────────────────────────────────────────────────────────
const FAILURE_THRESHOLD_DEGRADED    = 2;  // failures before DEGRADED
const FAILURE_THRESHOLD_UNAVAILABLE = 5;  // failures before UNAVAILABLE
const RATE_LIMIT_BACKOFF_MS         = 60_000;  // 60s backoff on 429
const LATENCY_WINDOW                = 10;      // rolling window for avg latency

// ── Default health entry ───────────────────────────────────────────────────
function makeEntry(model = null) {
  return {
    state:           HEALTH_STATE.HEALTHY,
    model,
    last_success:    null,
    last_failure:    null,
    failure_count:   0,
    total_requests:  0,
    rate_limit_until:null,
    latency_window:  [],   // last N latencies
    avg_latency_ms:  null,
  };
}

// ── Singleton ─────────────────────────────────────────────────────────────
let _instance = null;

class ProviderHealthMonitor {
  constructor() {
    this._providers = {};
  }

  static getInstance() {
    if (!_instance) _instance = new ProviderHealthMonitor();
    return _instance;
  }

  // ── Register a provider ────────────────────────────────────────────────
  register(name, model = null) {
    if (!this._providers[name]) {
      this._providers[name] = makeEntry(model);
    } else if (model) {
      this._providers[name].model = model;
    }
  }

  // ── Mark provider as explicitly disabled ───────────────────────────────
  disable(name) {
    this._ensureEntry(name);
    this._providers[name].state = HEALTH_STATE.DISABLED;
  }

  // ── Record a successful call ────────────────────────────────────────────
  recordSuccess(name, latencyMs = null) {
    const entry = this._ensureEntry(name);

    entry.failure_count  = 0;
    entry.last_success   = new Date().toISOString();
    entry.total_requests += 1;

    if (latencyMs !== null && typeof latencyMs === "number") {
      entry.latency_window.push(latencyMs);
      if (entry.latency_window.length > LATENCY_WINDOW) {
        entry.latency_window.shift();
      }
      entry.avg_latency_ms = Math.round(
        entry.latency_window.reduce((a, b) => a + b, 0) / entry.latency_window.length
      );
    }

    // Clear rate-limit if it has expired
    if (entry.state === HEALTH_STATE.RATE_LIMITED && entry.rate_limit_until) {
      if (Date.now() > entry.rate_limit_until) {
        entry.state = HEALTH_STATE.DEGRADED; // Recover to DEGRADED after cooldown
        entry.rate_limit_until = null;
      }
    }

    // Determine new state
    if (entry.state === HEALTH_STATE.DISABLED) return; // Don't auto-recover disabled
    entry.state = HEALTH_STATE.HEALTHY;

    logger.info(`[ProviderHealth] ${name} → HEALTHY`, {
      latencyMs, avg_latency_ms: entry.avg_latency_ms,
    });
  }

  // ── Record a failed call ────────────────────────────────────────────────
  recordFailure(name, error = null, opts = {}) {
    const entry = this._ensureEntry(name);
    if (entry.state === HEALTH_STATE.DISABLED) return;

    entry.failure_count  += 1;
    entry.last_failure    = new Date().toISOString();
    entry.total_requests += 1;

    // Detect rate limiting
    const isRateLimit = opts.statusCode === 429
      || (error?.message || "").toLowerCase().includes("rate limit")
      || (error?.message || "").toLowerCase().includes("429");

    if (isRateLimit) {
      entry.state           = HEALTH_STATE.RATE_LIMITED;
      entry.rate_limit_until = Date.now() + RATE_LIMIT_BACKOFF_MS; // Store as numeric timestamp
      logger.warn(`[ProviderHealth] ${name} → RATE_LIMITED`, {
        backoff_until: new Date(entry.rate_limit_until).toISOString(),
      });
      return;
    }

    // Escalate by failure count
    if (entry.failure_count >= FAILURE_THRESHOLD_UNAVAILABLE) {
      entry.state = HEALTH_STATE.UNAVAILABLE;
      logger.error(`[ProviderHealth] ${name} → UNAVAILABLE`, {
        failure_count: entry.failure_count,
        error: error?.message,
      });
    } else if (entry.failure_count >= FAILURE_THRESHOLD_DEGRADED) {
      entry.state = HEALTH_STATE.DEGRADED;
      logger.warn(`[ProviderHealth] ${name} → DEGRADED`, {
        failure_count: entry.failure_count,
        error: error?.message,
      });
    }
  }

  // ── Check if provider is usable ────────────────────────────────────────
  isUsable(name) {
    const entry = this._providers[name];
    if (!entry) return true; // Unknown provider — optimistically try

    // RATE_LIMITED: Check if cooldown has expired
    if (entry.state === HEALTH_STATE.RATE_LIMITED) {
      if (entry.rate_limit_until && Date.now() > entry.rate_limit_until) {
        // Cooldown expired — recover to DEGRADED
        entry.state = HEALTH_STATE.DEGRADED;
        entry.rate_limit_until = null;
      } else {
        // Still rate limited
        return false;
      }
    }

    return entry.state !== HEALTH_STATE.DISABLED
        && entry.state !== HEALTH_STATE.UNAVAILABLE;
  }

  // ── Get health for one provider ────────────────────────────────────────
  getHealth(name) {
    const entry = this._providers[name];
    if (!entry) return { state: HEALTH_STATE.HEALTHY, model: null };
    return {
      state:            entry.state,
      model:            entry.model,
      last_success:     entry.last_success,
      last_failure:     entry.last_failure,
      failure_count:    entry.failure_count,
      total_requests:   entry.total_requests,
      avg_latency_ms:   entry.avg_latency_ms,
      rate_limit_until: entry.rate_limit_until,
    };
  }

  // ── Get summary of all providers ──────────────────────────────────────
  getHealthSummary() {
    const summary = {};
    for (const [name, entry] of Object.entries(this._providers)) {
      summary[name] = {
        state:          entry.state,
        model:          entry.model,
        failure_count:  entry.failure_count,
        avg_latency_ms: entry.avg_latency_ms,
        last_success:   entry.last_success,
        last_failure:   entry.last_failure,
      };
    }
    return summary;
  }

  // ── Reset (test/dev only) ──────────────────────────────────────────────
  reset(name = null) {
    if (name) {
      this._providers[name] = makeEntry(this._providers[name]?.model);
    } else {
      this._providers = {};
    }
  }

  // ── Private ────────────────────────────────────────────────────────────
  _ensureEntry(name) {
    if (!this._providers[name]) {
      this._providers[name] = makeEntry();
    }
    return this._providers[name];
  }
}

module.exports = { ProviderHealthMonitor, HEALTH_STATE };
