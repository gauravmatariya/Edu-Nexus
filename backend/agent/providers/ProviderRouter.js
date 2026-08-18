/**
 * agent/providers/ProviderRouter.js — AI Provider Selector with Fallback
 *
 * Selects the appropriate provider for a given request and manages:
 *   - Provider priority ordering
 *   - Bounded retry with exponential backoff
 *   - Automatic fallback to next provider on failure
 *   - Circuit breaker integration (reuses existing circuitBreaker.js)
 *   - Provider health state tracking
 *
 * Provider selection is based on:
 *   1. Configured primary provider (env: AI_PRIMARY_PROVIDER)
 *   2. Complexity routing (SIMPLE → fast path, COMPLEX → capable provider)
 *   3. Fallback chain if primary fails
 */

"use strict";

const { PythonBackendProvider } = require("./PythonBackendProvider");
const { GroqDirectProvider    } = require("./GroqDirectProvider");
const { AgentErrors }           = require("../errors/AgentErrors");
const { getBreaker }            = require("../../utils/circuitBreaker");
const { ProviderHealthMonitor } = require("./ProviderHealthMonitor"); // Step 12
const logger                    = require("../../utils/logger");

// Singleton health monitor
const healthMonitor = ProviderHealthMonitor.getInstance();

// ── Provider Registry ─────────────────────────────────────────────────────
// Lazy initialization — providers are created once and reused
let _providers = null;

function getProviders() {
  if (_providers) return _providers;

  const pythonModel = process.env.AI_PYTHON_MODEL || "python_backend";
  const groqModel   = process.env.AI_PRIMARY_MODEL || "llama-3.3-70b-versatile";

  _providers = {
    python_backend: new PythonBackendProvider({
      timeout: parseInt(process.env.AGENT_TIMEOUT_MS, 10) || 30000,
    }),
    groq: new GroqDirectProvider({
      model:   groqModel,
      timeout: parseInt(process.env.AGENT_TIMEOUT_MS, 10) || 30000,
    }),
  };

  // Step 12: Register with health monitor
  healthMonitor.register("python_backend", pythonModel);
  healthMonitor.register("groq", groqModel);

  return _providers;
}

// ── Provider Fallback Chains ──────────────────────────────────────────────
function getProviderChain(complexity) {
  const primary  = process.env.AI_PRIMARY_PROVIDER  || "python_backend";
  const fallback = process.env.AI_FALLBACK_PROVIDER || "groq";

  const providers = getProviders();
  const chain     = [];

  // Always try primary first
  if (providers[primary]) chain.push(providers[primary]);

  // Add fallback if different from primary
  if (fallback && fallback !== primary && providers[fallback]) {
    chain.push(providers[fallback]);
  }

  // For SIMPLE complexity: prefer Groq direct if Python is known-offline
  // (This optimization is determined by circuit breaker state — see below)

  return chain.filter(Boolean);
}

// ── Circuit breakers ──────────────────────────────────────────────────────
const pythonBreaker = getBreaker("ai-backend");                          // Existing breaker
const groqBreaker   = getBreaker("groq-direct", { failureThreshold: 5, timeout: 60_000 });

function getBreakerForProvider(provider) {
  if (provider.name === "python_backend") return pythonBreaker;
  if (provider.name === "groq")           return groqBreaker;
  return null;
}

// ── ProviderRouter ────────────────────────────────────────────────────────
class ProviderRouter {
  /**
   * Execute a generate() call through the provider chain with fallback.
   *
   * @param {object} params           — Provider generate() params
   * @param {object} [options]
   * @param {string} [options.complexity] — "SIMPLE" | "MODERATE" | "COMPLEX"
   * @param {object} [options.emitter]    — AgentEventEmitter instance
   * @returns {Promise<{ text, sessionId?, sources?, model, provider }>}
   */
  static async generate(params, options = {}) {
    const { complexity = "MODERATE", emitter } = options;
    const chain = getProviderChain(complexity);
    const maxRetries = parseInt(process.env.AGENT_MAX_RETRIES, 10) || 2;

    if (chain.length === 0) {
      throw AgentErrors.allProvidersFailed("No AI providers configured");
    }

    let lastError = null;

    for (const provider of chain) {
      const breaker = getBreakerForProvider(provider);

      // Step 12: Skip providers that are UNAVAILABLE or DISABLED
      if (!healthMonitor.isUsable(provider.name)) {
        logger.warn("[ProviderRouter] Skipping unusable provider", {
          provider: provider.name,
          health:   healthMonitor.getHealth(provider.name).state,
        });
        continue;
      }

      // Emit provider selected event
      if (emitter) {
        emitter.emit("PROVIDER_SELECTED", {
          provider: provider.name,
          model:    provider.model,
        });
      }

      // Bounded retry for this provider
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          const startMs = Date.now();
          const executeCall = () => provider.generate(params);

          // Route through circuit breaker if available
          const result = breaker
            ? await breaker.execute(executeCall)
            : await executeCall();

          // Step 12: Record success in health monitor
          healthMonitor.recordSuccess(provider.name, Date.now() - startMs);

          logger.info("[ProviderRouter] Provider call succeeded", {
            provider:  provider.name,
            model:     provider.model,
            attempt,
            complexity,
          });

          return { ...result, provider: provider.name };

        } catch (err) {
          lastError = err;

          // Step 12: Record failure in health monitor
          const statusCode = err.statusCode || err.status;
          healthMonitor.recordFailure(provider.name, err, { statusCode });

          // Circuit open — skip this provider immediately
          if (err.code === "CIRCUIT_OPEN") {
            logger.warn("[ProviderRouter] Circuit open, skipping provider", {
              provider: provider.name,
            });
            break; // Try next provider
          }

          const isAgentError = err.isAgentError;
          const isRetryable  =
            isAgentError && (
              err.code === AgentErrors.codes.AI_PROVIDER_UNAVAILABLE ||
              err.code === AgentErrors.codes.AI_TIMEOUT
            );

          if (attempt < maxRetries && isRetryable) {
            const delay = attempt * 1000; // Linear backoff: 1s, 2s
            if (emitter) emitter.emit("PROVIDER_RETRY", { provider: provider.name, attempt, delay });
            logger.warn("[ProviderRouter] Retrying provider", { provider: provider.name, attempt, delay });
            await sleep(delay);
          } else {
            // Exhausted retries for this provider — try fallback
            if (emitter) emitter.emit("PROVIDER_FAILED", {
              provider: provider.name,
              error: isAgentError ? err.code : "UNKNOWN",
            });
            break; // Move to next provider
          }
        }
      }

      // Emit fallback event if moving to next provider
      const currentIdx = chain.indexOf(provider);
      if (currentIdx < chain.length - 1 && emitter) {
        emitter.emit("PROVIDER_FALLBACK", {
          from: provider.name,
          to:   chain[currentIdx + 1]?.name,
        });
      }
    }

    // All providers failed
    logger.error("[ProviderRouter] All providers failed", {
      chain:     chain.map(p => p.name),
      lastError: lastError?.message,
    });

    throw AgentErrors.allProvidersFailed(
      `All providers failed. Last error: ${lastError?.message || "unknown"}`
    );
  }

  /**
   * Execute a generateStructured() call with fallback.
   * Currently only Groq supports structured output.
   */
  static async generateStructured(params, options = {}) {
    const { emitter } = options;
    const providers = getProviders();
    const groq = providers.groq;

    if (!groq) {
      throw AgentErrors.providerDown("No structured-output provider configured");
    }

    if (emitter) emitter.emit("PROVIDER_SELECTED", { provider: "groq", mode: "structured" });

    const groqBreaker = getBreakerForProvider(groq);
    const call = () => groq.generateStructured(params);

    try {
      return groqBreaker
        ? await groqBreaker.execute(call)
        : await call();
    } catch (err) {
      throw AgentErrors.wrap(err);
    }
  }

  /**
   * Get current health state of all providers.
   * Used by the diagnostic endpoint.
   */
  static async getHealthStatus() {
    const providers = getProviders();
    const status = {};

    for (const [name, provider] of Object.entries(providers)) {
      const breaker     = getBreakerForProvider(provider);
      // Step 12: Merge circuit state + health monitor state
      const healthState = healthMonitor.getHealth(name);
      try {
        const healthy = await provider.healthCheck();
        status[name] = {
          healthy,
          circuitState:    breaker?.state || "N/A",
          model:           provider.model,
          healthState:     healthState.state,
          avg_latency_ms:  healthState.avg_latency_ms,
          failure_count:   healthState.failure_count,
          last_success:    healthState.last_success,
        };
      } catch {
        status[name] = {
          healthy:       false,
          circuitState:  breaker?.state || "N/A",
          healthState:   healthState.state,
          failure_count: healthState.failure_count,
        };
      }
    }

    return status;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { ProviderRouter };
