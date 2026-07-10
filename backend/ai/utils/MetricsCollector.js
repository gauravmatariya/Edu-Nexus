/**
 * ai/utils/MetricsCollector.js
 *
 * Performance Metrics Collector (AI Module Only).
 *
 * Aggregates performance metrics from across the AI module:
 * request counts, latency distributions, error rates, and
 * per-capability usage counters.
 *
 * SCOPE: AI module only. Does not touch application-level metrics.
 *
 * DESIGN:
 *  - In-memory ring buffer for latency samples (no external dependency)
 *  - Metrics are reset on module restart (ephemeral by design at this phase)
 *  - Exportable snapshot for health endpoints and diagnostics
 *  - Zero allocation overhead when telemetry is disabled
 */

"use strict";

const RING_BUFFER_SIZE = 500; // Keep last N latency samples

class RingBuffer {
  constructor(capacity) {
    this._buf  = new Array(capacity).fill(null);
    this._cap  = capacity;
    this._head = 0;
    this._size = 0;
  }

  push(value) {
    this._buf[this._head] = value;
    this._head = (this._head + 1) % this._cap;
    if (this._size < this._cap) this._size++;
  }

  values() {
    return this._buf.slice(0, this._size).filter(v => v !== null);
  }

  get size() { return this._size; }
}

class MetricsCollector {
  constructor() {
    this._enabled = false; // toggled by FeatureDiscovery when telemetry flag is true
    this._reset();
  }

  _reset() {
    this._counters = {
      requestsTotal:   0,
      requestsSuccess: 0,
      requestsFailed:  0,
      cacheHits:       0,
      cacheMisses:     0,
    };
    this._latencies      = new RingBuffer(RING_BUFFER_SIZE);
    this._capabilityHits = new Map(); // capabilityId → count
    this._startedAt      = new Date();
    this._errors         = [];        // last 10 error summaries (no stack traces)
  }

  // ── Control ───────────────────────────────────────────────────────────────

  enable()  { this._enabled = true; }
  disable() { this._enabled = false; }
  reset()   { this._reset(); }

  // ── Recording ─────────────────────────────────────────────────────────────

  /** Record a completed request with its outcome and latency. */
  recordRequest({ success, latencyMs, capabilityId }) {
    if (!this._enabled) return;
    this._counters.requestsTotal++;
    if (success) this._counters.requestsSuccess++;
    else         this._counters.requestsFailed++;
    if (typeof latencyMs === "number" && latencyMs >= 0) {
      this._latencies.push(latencyMs);
    }
    if (capabilityId) {
      this._capabilityHits.set(
        capabilityId,
        (this._capabilityHits.get(capabilityId) || 0) + 1
      );
    }
  }

  recordCacheHit()  { if (this._enabled) this._counters.cacheHits++; }
  recordCacheMiss() { if (this._enabled) this._counters.cacheMisses++; }

  /** Record an error summary (no stack trace, no user data). */
  recordError({ code, message }) {
    if (!this._enabled) return;
    const summary = { code, message: String(message).slice(0, 200), at: new Date().toISOString() };
    this._errors.push(summary);
    if (this._errors.length > 10) this._errors.shift(); // keep last 10
  }

  // ── Aggregation ───────────────────────────────────────────────────────────

  _computeLatencyStats() {
    const samples = this._latencies.values();
    if (samples.length === 0) {
      return { p50: null, p95: null, p99: null, avg: null, min: null, max: null, count: 0 };
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const pct    = (p) => sorted[Math.floor(sorted.length * p / 100)];
    const sum    = sorted.reduce((a, b) => a + b, 0);
    return {
      p50:   pct(50),
      p95:   pct(95),
      p99:   pct(99),
      avg:   Math.round(sum / sorted.length),
      min:   sorted[0],
      max:   sorted[sorted.length - 1],
      count: sorted.length,
    };
  }

  // ── Snapshot ──────────────────────────────────────────────────────────────

  /**
   * Return a diagnostics-safe metrics snapshot.
   * @returns {Object}
   */
  snapshot() {
    const uptimeMs = Date.now() - this._startedAt.getTime();
    const capHits  = {};
    for (const [k, v] of this._capabilityHits.entries()) {
      capHits[k] = v;
    }
    return {
      enabled:        this._enabled,
      uptimeMs,
      counters:       { ...this._counters },
      latency:        this._computeLatencyStats(),
      capabilityHits: capHits,
      recentErrors:   [...this._errors],
    };
  }
}

const metricsCollector = new MetricsCollector();

module.exports = { MetricsCollector, metricsCollector };
