"""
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
 """


const LIFECYCLE_STATES = Object.freeze({
  IDLE:          "IDLE",
  INITIALIZING:  "INITIALIZING",
  READY:         "READY",
  SHUTTING_DOWN: "SHUTTING_DOWN",
  STOPPED:       "STOPPED",
  FAILED:        "FAILED",
});

class LifecycleManager:
  def __init__(self, ):
    self._state     = LIFECYCLE_STATES.IDLE;
    self._startedAt = None;
    self._stoppedAt = None;
    self._error     = None;
    self._hooks     = { onReady: [], onShutdown: [], onFailed: [] };

  # ── State accessors ───────────────────────────────────────────────────────

  @property

  def state(self): return self._state; }
  @property
  def isReady(self): return self._state === LIFECYCLE_STATES.READY; }
  @property
  def isStopped(self): return self._state === LIFECYCLE_STATES.STOPPED || self._state === LIFECYCLE_STATES.FAILED; }

  """
   * Register a hook to run when a lifecycle event fires.
   * @param {"onReady"|"onShutdown"|"onFailed"} event
   * @param {Function} fn
   """
  def on(self, event, fn):
    if (!self._hooks[event]) raise Exception(`Unknown lifecycle event: ${event}`)
    if (typeof fn !== "function") raise Exception("Hook must be a function")
    self._hooks[event].push(fn);

  # ── Lifecycle transitions ─────────────────────────────────────────────────

  """
   * Run the provided async initializer function and advance state to READY.
   * Idempotent — subsequent calls while READY are ignored.
   *
   * @param {() => Promise<void>} initFn  Async initialization logic.
   * @returns {Promise<void>}
   """
  async def initialize(self, initFn):
    if (self._state === LIFECYCLE_STATES.READY) return;
    def if(self, self._state === LIFECYCLE_STATES.INITIALIZING):
      raise Exception("LifecycleManager: initialization already in progress")

    def if(self, self.isStopped):
      raise Exception("LifecycleManager: cannot re-initialize a stopped module")

    self._transition(LIFECYCLE_STATES.INITIALIZING);

    try {
      if (typeof initFn === "function") await initFn();
      self._startedAt = new Date();
      self._transition(LIFECYCLE_STATES.READY);
      await self._runHooks("onReady");
    } catch (err) {
      self._error = err;
      self._transition(LIFECYCLE_STATES.FAILED);
      await self._runHooks("onFailed", err);
      throw err;


  """
   * Gracefully stop the module. Runs shutdown hooks in reverse registration order.
   * @param {() => Promise<void>} [shutdownFn]  Optional additional cleanup.
   * @returns {Promise<void>}
   """
  async def shutdown(self, shutdownFn):
    if (self.isStopped) return;
    if (self._state === LIFECYCLE_STATES.SHUTTING_DOWN) return;

    self._transition(LIFECYCLE_STATES.SHUTTING_DOWN);

    try {
      # Run registered hooks in reverse order (LIFO)
      const reversed = [...self._hooks.onShutdown].reverse();
      def for(self, const fn of reversed):
        await fn();

      if (typeof shutdownFn === "function") await shutdownFn();
    } finally {
      self._stoppedAt = new Date();
      self._transition(LIFECYCLE_STATES.STOPPED);


  """
   * Return a snapshot of the current lifecycle status for health checks.
   * @returns {Object}
   """
  def status(self, ):
    return {
      state:     self._state,
      startedAt: self._startedAt,
      stoppedAt: self._stoppedAt,
      error:     self._error ? self._error.message : None,
      uptimeMs:  self._startedAt && self.isReady
        ? (Date.now() - self._startedAt.getTime())
        : None,


  # ── Private helpers ───────────────────────────────────────────────────────

  def _transition(self, newState):
    self._state = newState;

  async def _runHooks(self, event, arg):
    def for(self, const fn of self._hooks[event]):
      try { await fn(arg); } catch { /* hooks must not crash the lifecycle */ }



const lifecycleManager = new LifecycleManager();

# module.exports removed{ LifecycleManager, lifecycleManager, LIFECYCLE_STATES };
