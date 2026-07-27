/**
 * utils/circuitBreaker.js — Lightweight circuit breaker implementation.
 *
 * States:
 *   CLOSED    — Normal operation. Requests pass through.
 *   OPEN      — Failure threshold exceeded. Requests are rejected immediately.
 *   HALF_OPEN — After timeout, one probe request is allowed through.
 *               If it succeeds → CLOSED. If it fails → OPEN again.
 *
 * Usage:
 *   const { getBreaker } = require("../utils/circuitBreaker");
 *   const breaker = getBreaker("ai-backend", { failureThreshold: 5 });
 *
 *   try {
 *     const result = await breaker.execute(() => axios.post(...));
 *   } catch (err) {
 *     if (err.code === "CIRCUIT_OPEN") {
 *       return res.status(503).set("Retry-After", err.retryAfter).json({ ... });
 *     }
 *     throw err;
 *   }
 */

const logger  = require("./logger");
const metrics = require("../config/metrics");
const { env } = require("../config/env");

const STATE = { CLOSED: "CLOSED", OPEN: "OPEN", HALF_OPEN: "HALF_OPEN" };

class CircuitBreaker {
  constructor(name, options = {}) {
    this.name             = name;
    this.failureThreshold = options.failureThreshold || env.CB_FAILURE_THRESHOLD;
    this.successThreshold = options.successThreshold || env.CB_SUCCESS_THRESHOLD;
    this.timeout          = options.timeout          || env.CB_TIMEOUT_MS;

    this._state          = STATE.CLOSED;
    this._failures       = 0;
    this._successes      = 0;
    this._lastFailureAt  = null;
    this._nextRetryAt    = null;
    this._totalCalls     = 0;
    this._totalFailures  = 0;
  }

  get state() { return this._state; }

  /**
   * Execute a function through the circuit breaker.
   * @param {Function} fn — async function to execute
   * @returns {Promise<*>}  — result of fn
   * @throws  CircuitOpenError if state is OPEN
   */
  async execute(fn) {
    this._totalCalls++;

    if (this._state === STATE.OPEN) {
      if (Date.now() < this._nextRetryAt) {
        const retryAfter = Math.ceil((this._nextRetryAt - Date.now()) / 1000);
        const err = new Error(`Circuit breaker OPEN for service "${this.name}"`);
        err.code = "CIRCUIT_OPEN";
        err.retryAfter = retryAfter;
        err.service = this.name;
        throw err;
      }
      // Timeout elapsed — move to HALF_OPEN
      this._transition(STATE.HALF_OPEN);
    }

    try {
      const result = await fn();
      this._onSuccess();
      return result;
    } catch (err) {
      // Don't count circuit-open errors or 4xx client errors as failures
      if (err.code !== "CIRCUIT_OPEN" && (!err.response || err.response.status >= 500)) {
        this._onFailure(err);
      }
      throw err;
    }
  }

  _onSuccess() {
    this._failures = 0;
    if (this._state === STATE.HALF_OPEN) {
      this._successes++;
      if (this._successes >= this.successThreshold) {
        this._transition(STATE.CLOSED);
      }
    }
  }

  _onFailure(err) {
    this._failures++;
    this._totalFailures++;
    this._lastFailureAt = new Date().toISOString();

    if (this._state === STATE.HALF_OPEN || this._failures >= this.failureThreshold) {
      this._transition(STATE.OPEN);
    }

    logger.warn("Circuit breaker failure recorded", {
      service:    this.name,
      state:      this._state,
      failures:   this._failures,
      threshold:  this.failureThreshold,
      error:      err.message,
    });
  }

  _transition(newState) {
    const prev = this._state;
    this._state = newState;

    if (newState === STATE.OPEN) {
      this._nextRetryAt = Date.now() + this.timeout;
      this._successes   = 0;
      metrics.inc("circuit_breaker_opens");
      logger.error("Circuit breaker OPENED", {
        service:      this.name,
        from:         prev,
        retryAt:      new Date(this._nextRetryAt).toISOString(),
        totalFailures: this._totalFailures,
      });
    } else if (newState === STATE.CLOSED) {
      this._failures  = 0;
      this._successes = 0;
      logger.info("Circuit breaker CLOSED (recovered)", {
        service: this.name,
        from:    prev,
      });
    } else if (newState === STATE.HALF_OPEN) {
      this._successes = 0;
      logger.info("Circuit breaker HALF_OPEN (probing)", {
        service: this.name,
        from:    prev,
      });
    }
  }

  getStats() {
    return {
      name:           this.name,
      state:          this._state,
      failures:       this._failures,
      totalCalls:     this._totalCalls,
      totalFailures:  this._totalFailures,
      lastFailureAt:  this._lastFailureAt,
      nextRetryAt:    this._nextRetryAt ? new Date(this._nextRetryAt).toISOString() : null,
      thresholds: {
        failure: this.failureThreshold,
        success: this.successThreshold,
        timeout: this.timeout,
      },
    };
  }
}

// ── Registry ──────────────────────────────────────────────────────────────
const _registry = new Map();

/**
 * Get or create a named circuit breaker.
 * Calling getBreaker with the same name always returns the same instance.
 */
function getBreaker(name, options = {}) {
  if (!_registry.has(name)) {
    _registry.set(name, new CircuitBreaker(name, options));
  }
  return _registry.get(name);
}

/**
 * Get stats for all registered circuit breakers.
 * Used by the /api/metrics endpoint.
 */
function getAllBreakerStates() {
  const result = {};
  _registry.forEach((breaker, name) => {
    result[name] = breaker.getStats();
  });
  return result;
}

// ── Pre-create named breakers used by the application ─────────────────────
getBreaker("ai-backend");
getBreaker("google-drive", { failureThreshold: 3, timeout: 60_000 });

module.exports = { getBreaker, getAllBreakerStates, CircuitBreaker, STATE };
