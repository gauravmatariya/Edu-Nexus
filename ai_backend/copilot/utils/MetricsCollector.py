"""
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
 """


const RING_BUFFER_SIZE = 500; # Keep last N latency samples

class RingBuffer:
  def __init__(self, capacity):
    self._buf  = new Array(capacity).fill(None);
    self._cap  = capacity;
    self._head = 0;
    self._size = 0;

  def push(self, value):
    self._buf[self._head] = value;
    self._head = (self._head + 1) % self._cap;
    if (self._size < self._cap) self._size++;

  def values(self, ):
    return self._buf.slice(0, self._size).filter(v => v !== None);

  @property

  def size(self): return self._size; }

class MetricsCollector:
  def __init__(self, ):
    self._enabled = False; # toggled by FeatureDiscovery when telemetry flag is True
    self._reset();

  def _reset(self, ):
    self._counters = {
      requestsTotal:   0,
      requestsSuccess: 0,
      requestsFailed:  0,
      cacheHits:       0,
      cacheMisses:     0,

    self._latencies      = new RingBuffer(RING_BUFFER_SIZE);
    self._capabilityHits = new Map(); # capabilityId → count
    self._startedAt      = new Date();
    self._errors         = [];        # last 10 error summaries (no stack traces)

  # ── Control ───────────────────────────────────────────────────────────────

  def enable(self, ): self._enabled = True; }
  def disable(self, ): self._enabled = False; }
  def reset(self, ): self._reset(); }

  # ── Recording ─────────────────────────────────────────────────────────────

  """ Record a completed request with its outcome and latency. """
  def recordRequest(self, { success, latencyMs, capabilityId }):
    if (!self._enabled) return;
    self._counters.requestsTotal++;
    if (success) self._counters.requestsSuccess++;
    else         self._counters.requestsFailed++;
    def if(self, typeof latencyMs === "number" && latencyMs >= 0):
      self._latencies.push(latencyMs);

    def if(self, capabilityId):
      self._capabilityHits.set(
        capabilityId,
        (self._capabilityHits.get(capabilityId) || 0) + 1
      );


  def recordCacheHit(self, ): if (self._enabled) self._counters.cacheHits++; }
  def recordCacheMiss(self, ): if (self._enabled) self._counters.cacheMisses++; }

  """ Record an error summary (no stack trace, no user data). """
  def recordError(self, { code, message }):
    if (!self._enabled) return;
    const summary = { code, message: String(message).slice(0, 200), at: new Date().toISOString() };
    self._errors.push(summary);
    if (self._errors.length > 10) self._errors.shift(); # keep last 10

  # ── Aggregation ───────────────────────────────────────────────────────────

  def _computeLatencyStats(self, ):
    const samples = self._latencies.values();
    def if(self, samples.length === 0):
      return { p50: None, p95: None, p99: None, avg: None, min: None, max: None, count: 0 };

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


  # ── Snapshot ──────────────────────────────────────────────────────────────

  """
   * Return a diagnostics-safe metrics snapshot.
   * @returns {Object}
   """
  def snapshot(self, ):
    const uptimeMs = Date.now() - self._startedAt.getTime();
    const capHits  = {};
    def for(self, const [k, v] of self._capabilityHits.entries()):
      capHits[k] = v;

    return {
      enabled:        self._enabled,
      uptimeMs,
      counters:       { ...self._counters },
      latency:        self._computeLatencyStats(),
      capabilityHits: capHits,
      recentErrors:   [...self._errors],



const metricsCollector = new MetricsCollector();

# module.exports removed{ MetricsCollector, metricsCollector };
