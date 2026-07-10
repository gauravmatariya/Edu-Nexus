/**
 * ai/core/LifecycleManager.js
 *
 * AI Module Lifecycle Manager.
 *
 * Manages the state machine for the AI module's initialization and shutdown
 * sequence. Guarantees a defined order of operations and prevents duplicate
 * initialization or premature access to unready components.
 *
 * States: IDLE → INITIALIZING → READY → SHUTTING_DOWN → STOPPED
 *
 * This module is intentionally side-effect-free at require time.
 * Call `lifecycleManager.initialize(initFn)` explicitly to start.
 */

"use strict";

const LIFECYCLE_STATES = Object.freeze({
  IDLE:          "IDLE",
  INITIALIZING:  "INITIALIZING",
  READY:         "READY",
  SHUTTING_DOWN: "SHUTTING_DOWN",
  STOPPED:       "STOPPED",
  FAILED:        "FAILED",
});

class LifecycleManager {
  constructor() {
    this._state     = LIFECYCLE_STATES.IDLE;
    this._startedAt = null;
    this._stoppedAt = null;
    this._error     = null;
    this._hooks     = { onReady: [], onShutdown: [], onFailed: [] };
  }

  // ── State accessors ───────────────────────────────────────────────────────

  get state()   { return this._state; }
  get isReady() { return this._state === LIFECYCLE_STATES.READY; }
  get isStopped() { return this._state === LIFECYCLE_STATES.STOPPED || this._state === LIFECYCLE_STATES.FAILED; }

  /**
   * Register a hook to run when a lifecycle event fires.
   * @param {"onReady"|"onShutdown"|"onFailed"} event
   * @param {Function} fn
   */
  on(event, fn) {
    if (!this._hooks[event]) throw new Error(`Unknown lifecycle event: ${event}`);
    if (typeof fn !== "function") throw new TypeError("Hook must be a function");
    this._hooks[event].push(fn);
  }

  // ── Lifecycle transitions ─────────────────────────────────────────────────

  /**
   * Run the provided async initializer function and advance state to READY.
   * Idempotent — subsequent calls while READY are ignored.
   *
   * @param {() => Promise<void>} initFn  Async initialization logic.
   * @returns {Promise<void>}
   */
  async initialize(initFn) {
    if (this._state === LIFECYCLE_STATES.READY) return;
    if (this._state === LIFECYCLE_STATES.INITIALIZING) {
      throw new Error("LifecycleManager: initialization already in progress");
    }
    if (this.isStopped) {
      throw new Error("LifecycleManager: cannot re-initialize a stopped module");
    }

    this._transition(LIFECYCLE_STATES.INITIALIZING);

    try {
      if (typeof initFn === "function") await initFn();
      this._startedAt = new Date();
      this._transition(LIFECYCLE_STATES.READY);
      await this._runHooks("onReady");
    } catch (err) {
      this._error = err;
      this._transition(LIFECYCLE_STATES.FAILED);
      await this._runHooks("onFailed", err);
      throw err;
    }
  }

  /**
   * Gracefully stop the module. Runs shutdown hooks in reverse registration order.
   * @param {() => Promise<void>} [shutdownFn]  Optional additional cleanup.
   * @returns {Promise<void>}
   */
  async shutdown(shutdownFn) {
    if (this.isStopped) return;
    if (this._state === LIFECYCLE_STATES.SHUTTING_DOWN) return;

    this._transition(LIFECYCLE_STATES.SHUTTING_DOWN);

    try {
      // Run registered hooks in reverse order (LIFO)
      const reversed = [...this._hooks.onShutdown].reverse();
      for (const fn of reversed) {
        await fn();
      }
      if (typeof shutdownFn === "function") await shutdownFn();
    } finally {
      this._stoppedAt = new Date();
      this._transition(LIFECYCLE_STATES.STOPPED);
    }
  }

  /**
   * Return a snapshot of the current lifecycle status for health checks.
   * @returns {Object}
   */
  status() {
    return {
      state:     this._state,
      startedAt: this._startedAt,
      stoppedAt: this._stoppedAt,
      error:     this._error ? this._error.message : null,
      uptimeMs:  this._startedAt && this.isReady
        ? (Date.now() - this._startedAt.getTime())
        : null,
    };
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  _transition(newState) {
    this._state = newState;
  }

  async _runHooks(event, arg) {
    for (const fn of this._hooks[event]) {
      try { await fn(arg); } catch { /* hooks must not crash the lifecycle */ }
    }
  }
}

const lifecycleManager = new LifecycleManager();

module.exports = { LifecycleManager, lifecycleManager, LIFECYCLE_STATES };
