/**
 * config/metrics.js — In-memory rolling metrics collector.
 *
 * Collects application-level performance and health metrics
 * in rolling 5-minute windows without any external dependency.
 *
 * Exposed via GET /api/metrics (admin-only).
 *
 * Metrics collected:
 *   Counters:   requests_total, errors_total, cache_hits, cache_misses,
 *               auth_failures, circuit_breaker_opens
 *   Gauges:     memory_rss_mb, active_sessions, queue_depth, db_pool_used
 *   Histograms: request_duration_ms (p50, p95, p99)
 */

const WINDOW_MS   = 5 * 60 * 1000; // 5-minute rolling window
const BUCKET_SIZE = 10 * 1000;     // 10-second buckets

// ── Counter store ─────────────────────────────────────────────────────────
const _counters = {
  requests_total:         0,
  errors_total:           0,
  cache_hits:             0,
  cache_misses:           0,
  auth_failures:          0,
  circuit_breaker_opens:  0,
  queue_jobs_created:     0,
  queue_jobs_failed:      0,
  queue_jobs_completed:   0,
};

// ── Gauge store (latest value) ────────────────────────────────────────────
const _gauges = {
  memory_rss_mb:    0,
  active_sessions:  0,
  queue_depth:      0,
  db_pool_used:     0,
};

// ── Histogram: rolling duration samples (last 5 min) ─────────────────────
let _durationSamples = []; // [{ ts, value }]

// Prune samples older than WINDOW_MS
function _pruneSamples() {
  const cutoff = Date.now() - WINDOW_MS;
  _durationSamples = _durationSamples.filter((s) => s.ts >= cutoff);
}

// ── Percentile calculation ────────────────────────────────────────────────
function _percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

// ── Public API ────────────────────────────────────────────────────────────
const metrics = {
  /** Increment a named counter */
  inc(name, amount = 1) {
    if (_counters[name] !== undefined) {
      _counters[name] += amount;
    }
  },

  /** Set a gauge to a specific value */
  gauge(name, value) {
    _gauges[name] = value;
  },

  /** Record a duration sample (ms) */
  recordDuration(ms) {
    _durationSamples.push({ ts: Date.now(), value: ms });
    // Auto-prune every 100 samples to avoid unbounded growth
    if (_durationSamples.length % 100 === 0) _pruneSamples();
  },

  /** Collect and return a snapshot of all current metrics */
  snapshot() {
    _pruneSamples();
    const mem = process.memoryUsage();
    _gauges.memory_rss_mb = Math.round(mem.rss / 1024 / 1024);

    const sorted = [..._durationSamples].map((s) => s.value).sort((a, b) => a - b);

    return {
      timestamp:    new Date().toISOString(),
      uptime_s:     Math.floor(process.uptime()),
      node_version: process.version,
      counters:     { ..._counters },
      gauges:       { ..._gauges },
      latency_ms: {
        p50:     _percentile(sorted, 50),
        p95:     _percentile(sorted, 95),
        p99:     _percentile(sorted, 99),
        samples: sorted.length,
        window:  `${WINDOW_MS / 60000}min`,
      },
      memory: {
        rss_mb:       Math.round(mem.rss / 1024 / 1024),
        heap_used_mb: Math.round(mem.heapUsed / 1024 / 1024),
        heap_total_mb: Math.round(mem.heapTotal / 1024 / 1024),
      },
    };
  },

  /** Reset all counters (useful for tests) */
  reset() {
    Object.keys(_counters).forEach((k) => { _counters[k] = 0; });
    Object.keys(_gauges).forEach((k) => { _gauges[k] = 0; });
    _durationSamples = [];
  },
};

// Refresh memory gauge every 30s automatically
setInterval(() => {
  _gauges.memory_rss_mb = Math.round(process.memoryUsage().rss / 1024 / 1024);
}, 30_000).unref();

module.exports = metrics;
