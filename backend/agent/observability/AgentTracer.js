/**
 * agent/observability/AgentTracer.js — Request Trace Tracker
 *
 * Tracks the full lifecycle of a single agent request:
 *   requestId → sessionId → conversationId → userId
 *
 * Stores the event log for diagnostic inspection.
 * The tracer is in-memory per-process only (not persisted).
 *
 * For production multi-instance deployments, replace with Redis.
 * For development, this is sufficient for debugging.
 */

"use strict";

const NodeCache = require("node-cache");

// ── In-memory trace store ─────────────────────────────────────────────────
// TTL = 30 minutes (traces are short-lived debugging aids)
const _traceStore = new NodeCache({ stdTTL: 30 * 60, checkperiod: 60 });

// Maximum number of stored traces (prevent memory growth)
const MAX_TRACES = 1000;

class AgentTracer {
  /**
   * Store a completed trace for diagnostic retrieval.
   *
   * @param {string} requestId
   * @param {object} trace
   * @param {string} trace.sessionId
   * @param {string} trace.conversationId
   * @param {string} trace.userId
   * @param {string} trace.intent
   * @param {string} trace.provider
   * @param {string} trace.model
   * @param {number} trace.durationMs
   * @param {string} trace.status
   * @param {Array}  trace.events       — Event log from AgentEventEmitter
   */
  static store(requestId, trace) {
    // Don't let the store grow unbounded
    if (_traceStore.keys().length >= MAX_TRACES) {
      const oldest = _traceStore.keys()[0];
      if (oldest) _traceStore.del(oldest);
    }

    // Strip anything that could be sensitive from the trace
    const safeTrace = {
      requestId,
      sessionId:      trace.sessionId      || null,
      conversationId: trace.conversationId || null,
      userId:         trace.userId         || null,
      role:           trace.role           || null,
      intent:         trace.intent         || null,
      complexity:     trace.complexity     || null,
      provider:       trace.provider       || null,
      model:          trace.model          || null,
      durationMs:     trace.durationMs     || 0,
      status:         trace.status         || "unknown",
      events:         (trace.events || []).map(e => ({
        type:      e.type,
        timestamp: e.timestamp,
        label:     e.label,
        // Only include safe operational fields from events
        provider:  e.provider  || undefined,
        intent:    e.intent    || undefined,
        step:      e.step      || undefined,
      })),
      storedAt: new Date().toISOString(),
    };

    _traceStore.set(requestId, safeTrace);
  }

  /**
   * Retrieve a trace by requestId.
   * Only accessible in development / non-production environments
   * through the diagnostic endpoint.
   *
   * @param {string} requestId
   * @returns {object|null}
   */
  static get(requestId) {
    return _traceStore.get(requestId) || null;
  }

  /**
   * List recent request IDs (for diagnostic overview).
   * @returns {string[]}
   */
  static list() {
    return _traceStore.keys();
  }

  /**
   * Clear a specific trace (e.g. after retrieval).
   */
  static clear(requestId) {
    _traceStore.del(requestId);
  }

  /**
   * Get store statistics.
   */
  static stats() {
    return {
      count:   _traceStore.keys().length,
      maxSize: MAX_TRACES,
      ttlSec:  30 * 60,
    };
  }
}

module.exports = { AgentTracer };
