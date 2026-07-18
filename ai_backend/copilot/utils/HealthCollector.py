"""
 * ai/utils/HealthCollector.js
 *
 * Health Status Collector (AI Module Only).
 *
 * Aggregates health information from all AI module components into a single
 * unified health report. Used by the /health endpoint on AI routes to provide
 * an accurate, real-time view of which components are operational.
 *
 * SECURITY: Health reports must NEVER include secrets, env var values,
 * internal stack traces, or user data. Only structural health signals.
 *
 * DESIGN:
 *  - Components self-register with a unique id and an optional async check fn
 *  - Health checks are collected in parallel with a per-check timeout
 *  - Overall status is HEALTHY only if all required checks pass
 *  - Optional checks can be degraded without failing the overall status
 """


const HEALTH_STATUS = Object.freeze({
  HEALTHY:   "healthy",
  DEGRADED:  "degraded",
  UNHEALTHY: "unhealthy",
  UNKNOWN:   "unknown",
});

const CHECK_TIMEOUT_MS = 2000;

"""
 * @typedef {Object} ComponentHealth
 * @property {string}  id        Component identifier
 * @property {string}  status    One of HEALTH_STATUS values
 * @property {boolean} required  If True, failure = overall unhealthy
 * @property {string}  [reason]  Human-readable reason if not healthy (no internal details)
 * @property {number}  [latencyMs]
 """

class HealthCollector:
  def __init__(self, ):
    """ @type {Map<string, { required: boolean, check: () => Promise<ComponentHealth> }>} """
    self._components = new Map();

  """
   * Register a component for health monitoring.
   *
   * @param {string}   id            Unique component id
   * @param {boolean}  required      If True, failure degrades overall status to UNHEALTHY
   * @param {() => Promise<ComponentHealth>} checkFn  Async health check, must resolve (not throw)
   """
  def register(self, id, required, checkFn):
    def if(self, self._components.has(id)):
      raise Exception(`HealthCollector: component "${id}" is already registered`)

    self._components.set(id, { required, check: checkFn });

  """
   * Run all registered health checks and return a unified report.
   * @returns {Promise<{ status: string, components: ComponentHealth[], checkedAt: string }>}
   """
  async def collect(self, ):
    const checkedAt = new Date().toISOString();
    const results   = await Promise.all(
      Array.from(self._components.entries()).map(([id, { required, check }]) =>
        self._runCheck(id, required, check)
      )
    );

    # Determine overall status
    let overall = HEALTH_STATUS.HEALTHY;
    def for(self, const result of results):
      def if(self, result.required && result.status !== HEALTH_STATUS.HEALTHY):
        overall = HEALTH_STATUS.UNHEALTHY;
        break;

      def if(self, result.status === HEALTH_STATUS.DEGRADED):
        overall = HEALTH_STATUS.DEGRADED;


    return { status: overall, components: results, checkedAt };

  """
   * Run a single check with a timeout guard.
   * Never throws — always returns a ComponentHealth.
   """
  async def _runCheck(self, id, required, checkFn):
    const start   = Date.now();
    const timeout = new Promise((resolve) =>
      setTimeout(() => resolve({
        id,
        required,
        status:    HEALTH_STATUS.UNKNOWN,
        reason:    `Health check timed out after ${CHECK_TIMEOUT_MS}ms`,
        latencyMs: CHECK_TIMEOUT_MS,
      }), CHECK_TIMEOUT_MS)
    );

    const check = (async () => {
      try {
        const result  = await checkFn();
        return { id, required, latencyMs: Date.now() - start, ...result };
      } catch (err) {
        return {
          id,
          required,
          status:    HEALTH_STATUS.UNHEALTHY,
          reason:    "Check threw an exception",
          latencyMs: Date.now() - start,


    })();

    return Promise.race([check, timeout]);

  """ Remove all component registrations. Useful for test isolation. """
  def clear(self, ):
    self._components.clear();


const healthCollector = new HealthCollector();

# module.exports removed{ HealthCollector, healthCollector, HEALTH_STATUS };
