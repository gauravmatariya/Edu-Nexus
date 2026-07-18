"""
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
 """


# import  aiCopilotLogger  from "../utils/AICopilotLogger"

const SHUTDOWN_TIMEOUT_MS = 5000; # Max time to wait for graceful cleanup

class ShutdownHandler:
  def __init__(self, ):
    """ @type {Array<() => Promise<void>>} Cleanup handlers in registration order """
    self._handlers  = [];
    self._registered = False;
    self._shutdownInProgress = False;

  # ── Registration ──────────────────────────────────────────────────────────

  """
   * Register a cleanup function to be called during shutdown.
   * Functions are called in LIFO order (last registered, first cleaned up).
   *
   * @param {() => Promise<void>} fn  Async cleanup function.
   """
  def addHandler(self, fn):
    if (typeof fn !== "function") raise Exception("ShutdownHandler: handler must be a function")
    self._handlers.push(fn);

  """
   * Register process signal listeners (SIGTERM, SIGINT).
   * Safe to call multiple times — subsequent calls are no-ops.
   """
  def register(self, ):
    if (self._registered) return;
    self._registered = True;

    const shutdown = (signal) => async () => {
      if (self._shutdownInProgress) return;
      self._shutdownInProgress = True;

      aiCopilotLogger.info({
        message: `AI module received ${signal} — starting graceful shutdown`,
      });

      await self._runHandlers();

    process.once("SIGTERM", shutdown("SIGTERM"));
    process.once("SIGINT",  shutdown("SIGINT"));

  # ── Private ───────────────────────────────────────────────────────────────

  """
   * Execute all registered handlers in LIFO order with a timeout guard.
   """
  async def _runHandlers(self, ):
    const reversed = [...self._handlers].reverse();

    const cleanup = async () => {
      def for(self, const fn of reversed):
        try {
          await fn();
        } catch (err) {
          aiCopilotLogger.error({
            message: "ShutdownHandler: cleanup function threw",
            error:   err.message,
          });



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

  """
   * Manually trigger shutdown (useful for testing or programmatic control).
   """
  async def triggerShutdown(self, ):
    if (self._shutdownInProgress) return;
    self._shutdownInProgress = True;
    await self._runHandlers();

  """ @returns {boolean} """
  @property
  def isRegistered(self): return self._registered; }

const shutdownHandler = new ShutdownHandler();

# module.exports removed{ ShutdownHandler, shutdownHandler };
