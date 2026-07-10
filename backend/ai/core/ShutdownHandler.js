/**
 * ai/core/ShutdownHandler.js
 *
 * Graceful Shutdown Handler (AI Module Only).
 *
 * Listens for SIGTERM / SIGINT signals and orchestrates an orderly shutdown
 * of the AI module's resources: draining the request queue, flushing metrics,
 * and notifying the LifecycleManager.
 *
 * IMPORTANT: This handler is scoped exclusively to the AI module.
 * It does NOT shut down the main Express server, MongoDB, or any other
 * part of the application. The main server handles its own shutdown separately.
 *
 * Signals are only registered when `register()` is explicitly called.
 * No side effects at require time.
 */

"use strict";

const { aiCopilotLogger } = require("../utils/AICopilotLogger");

const SHUTDOWN_TIMEOUT_MS = 5000; // Max time to wait for graceful cleanup

class ShutdownHandler {
  constructor() {
    /** @type {Array<() => Promise<void>>} Cleanup handlers in registration order */
    this._handlers  = [];
    this._registered = false;
    this._shutdownInProgress = false;
  }

  // ── Registration ──────────────────────────────────────────────────────────

  /**
   * Register a cleanup function to be called during shutdown.
   * Functions are called in LIFO order (last registered, first cleaned up).
   *
   * @param {() => Promise<void>} fn  Async cleanup function.
   */
  addHandler(fn) {
    if (typeof fn !== "function") throw new TypeError("ShutdownHandler: handler must be a function");
    this._handlers.push(fn);
  }

  /**
   * Register process signal listeners (SIGTERM, SIGINT).
   * Safe to call multiple times — subsequent calls are no-ops.
   */
  register() {
    if (this._registered) return;
    this._registered = true;

    const shutdown = (signal) => async () => {
      if (this._shutdownInProgress) return;
      this._shutdownInProgress = true;

      aiCopilotLogger.info({
        message: `AI module received ${signal} — starting graceful shutdown`,
      });

      await this._runHandlers();
    };

    process.once("SIGTERM", shutdown("SIGTERM"));
    process.once("SIGINT",  shutdown("SIGINT"));
  }

  // ── Private ───────────────────────────────────────────────────────────────

  /**
   * Execute all registered handlers in LIFO order with a timeout guard.
   */
  async _runHandlers() {
    const reversed = [...this._handlers].reverse();

    const cleanup = async () => {
      for (const fn of reversed) {
        try {
          await fn();
        } catch (err) {
          aiCopilotLogger.error({
            message: "ShutdownHandler: cleanup function threw",
            error:   err.message,
          });
        }
      }
    };

    const timeout = new Promise(resolve =>
      setTimeout(() => {
        aiCopilotLogger.warn({
          message: `ShutdownHandler: graceful shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms timeout`,
        });
        resolve();
      }, SHUTDOWN_TIMEOUT_MS)
    );

    await Promise.race([cleanup(), timeout]);

    aiCopilotLogger.info({ message: "AI module shutdown complete" });
  }

  /**
   * Manually trigger shutdown (useful for testing or programmatic control).
   */
  async triggerShutdown() {
    if (this._shutdownInProgress) return;
    this._shutdownInProgress = true;
    await this._runHandlers();
  }

  /** @returns {boolean} */
  get isRegistered() { return this._registered; }
}

const shutdownHandler = new ShutdownHandler();

module.exports = { ShutdownHandler, shutdownHandler };
