/**
 * ai/infrastructure/ProviderAdapter.js
 *
 * AI Provider Adapter Interface (Future AI Provider Abstraction Layer).
 *
 * Defines the contract that any AI provider integration (Google Gemini,
 * OpenAI, Anthropic, Ollama, etc.) must implement before it can be
 * registered with the AI module.
 *
 * CURRENT STATUS: Placeholder interface only. No provider is connected.
 * No API keys, no network calls, no model configuration.
 *
 * Design goals:
 *  - Provider-agnostic: all providers speak the same interface
 *  - The AI module never imports a provider SDK directly — only via adapters
 *  - Health checks are mandatory so the HealthCollector can monitor providers
 *  - Token/cost estimation is part of the interface for future budget guards
 */

"use strict";

class NotImplementedError extends Error {
  constructor(method) {
    super(`ProviderAdapter: "${method}" is not yet implemented. Wire a concrete provider adapter in a future phase.`);
    this.name = "NotImplementedError";
  }
}

/**
 * @typedef {Object} ProviderRequest
 * @property {string}   model       Model identifier (e.g. "gemini-1.5-flash")
 * @property {Array}    messages    Conversation history in standard format
 * @property {Object}   [options]   Provider-specific options (temperature, maxTokens, etc.)
 */

/**
 * @typedef {Object} ProviderResponse
 * @property {string}   content     Generated text response
 * @property {Object}   [usage]     Token usage stats { inputTokens, outputTokens }
 * @property {string}   [model]     Actual model used (may differ from requested)
 * @property {number}   latencyMs   Time taken for the provider call
 */

/**
 * @typedef {Object} ProviderHealthStatus
 * @property {boolean}  available   Whether the provider is reachable
 * @property {string}   [error]     Error message if not available (no stack traces)
 * @property {number}   [latencyMs] Ping latency in ms
 */

class ProviderAdapter {
  /**
   * @param {string} providerId  Unique identifier for this provider (e.g. "gemini", "openai")
   */
  constructor(providerId) {
    if (!providerId) throw new TypeError("ProviderAdapter: providerId is required");
    this.providerId  = providerId;
    this.initialized = false;
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * Initialize the provider (load SDK, validate config, test connectivity).
   * Must be called before any generate() calls.
   * @returns {Promise<void>}
   */
  async initialize() {
    throw new NotImplementedError("initialize");
  }

  /**
   * Release resources held by this provider.
   * @returns {Promise<void>}
   */
  async dispose() {
    throw new NotImplementedError("dispose");
  }

  // ── Core operations ───────────────────────────────────────────────────────

  /**
   * Send a generation request to the AI provider.
   * @param {ProviderRequest} request
   * @returns {Promise<ProviderResponse>}
   */
  async generate(request) {  // eslint-disable-line no-unused-vars
    throw new NotImplementedError("generate");
  }

  /**
   * Create vector embeddings for the given text inputs.
   * @param {string[]} texts
   * @returns {Promise<number[][]>}  Array of embedding vectors
   */
  async embed(texts) {       // eslint-disable-line no-unused-vars
    throw new NotImplementedError("embed");
  }

  // ── Observability ─────────────────────────────────────────────────────────

  /**
   * Check provider health (reachability, auth validity).
   * Must NOT throw — always return a ProviderHealthStatus.
   * @returns {Promise<ProviderHealthStatus>}
   */
  async healthCheck() {
    throw new NotImplementedError("healthCheck");
  }

  /**
   * Estimate token count and cost for a request (pre-call budget check).
   * @param {ProviderRequest} request
   * @returns {Promise<{ estimatedTokens: number, estimatedCostUsd: number|null }>}
   */
  async estimateCost(request) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("estimateCost");
  }

  /**
   * Return provider metadata for diagnostics (no secrets).
   * @returns {Object}
   */
  meta() {
    return {
      providerId:     this.providerId,
      initialized:    this.initialized,
      implementation: "ProviderAdapter (placeholder — not yet wired)",
    };
  }
}

module.exports = { ProviderAdapter };
