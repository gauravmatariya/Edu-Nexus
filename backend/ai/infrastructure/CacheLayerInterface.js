/**
 * ai/infrastructure/CacheLayerInterface.js
 *
 * AI Cache Layer Interface (Placeholder).
 *
 * Defines the contract that any future AI caching implementation must satisfy.
 * This interface-as-class pattern allows downstream code (services, providers)
 * to program against the interface without depending on a specific cache
 * technology (Redis, in-memory, Memcached, etc.).
 *
 * CURRENT STATUS: Placeholder. All methods throw NotImplementedError.
 * The concrete adapter will be wired in a future approved phase when a
 * caching provider is selected and configured.
 *
 * Key design decisions:
 *  - TTL-based expiry is mandatory (no infinite cache entries)
 *  - Keys are namespaced to avoid collisions with main app cache
 *  - Operations are async to accommodate remote cache backends
 *  - Serialization/deserialization is handled by the concrete adapter
 */

"use strict";

const AI_CACHE_NAMESPACE = "ai_copilot";
const AI_DEFAULT_TTL_S   = 300; // 5 minutes

class NotImplementedError extends Error {
  constructor(method) {
    super(`CacheLayerInterface: "${method}" is not yet implemented. Wire a concrete adapter in a future phase.`);
    this.name = "NotImplementedError";
  }
}

class CacheLayerInterface {
  constructor(namespace = AI_CACHE_NAMESPACE) {
    this.namespace = namespace;
  }

  /**
   * Build a namespaced cache key.
   * @param {string} key
   * @returns {string}
   */
  _buildKey(key) {
    return `${this.namespace}:${key}`;
  }

  // ── Interface contract (must be implemented by concrete adapters) ─────────

  /**
   * Retrieve a cached value.
   * @param {string} key
   * @returns {Promise<any|null>}  The cached value, or null if not found / expired.
   */
  async get(key) {          // eslint-disable-line no-unused-vars
    throw new NotImplementedError("get");
  }

  /**
   * Store a value in the cache.
   * @param {string} key
   * @param {any}    value
   * @param {number} [ttlSeconds=AI_DEFAULT_TTL_S]  Time-to-live in seconds.
   * @returns {Promise<void>}
   */
  async set(key, value, ttlSeconds = AI_DEFAULT_TTL_S) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("set");
  }

  /**
   * Delete a cached value.
   * @param {string} key
   * @returns {Promise<void>}
   */
  async delete(key) {       // eslint-disable-line no-unused-vars
    throw new NotImplementedError("delete");
  }

  /**
   * Check if a key exists and has not expired.
   * @param {string} key
   * @returns {Promise<boolean>}
   */
  async has(key) {          // eslint-disable-line no-unused-vars
    throw new NotImplementedError("has");
  }

  /**
   * Clear all entries in this namespace.
   * @returns {Promise<void>}
   */
  async flush() {
    throw new NotImplementedError("flush");
  }

  /**
   * Cache-aside helper: return cached value if present, else call fetchFn,
   * store the result, and return it.
   *
   * @param {string}          key
   * @param {number}          ttlSeconds
   * @param {() => Promise<any>} fetchFn
   * @returns {Promise<any>}
   */
  async getOrSet(key, ttlSeconds, fetchFn) {
    const cached = await this.get(key);
    if (cached !== null) return cached;
    const value = await fetchFn();
    await this.set(key, value, ttlSeconds);
    return value;
  }

  /**
   * Return interface metadata for diagnostics.
   * @returns {Object}
   */
  meta() {
    return {
      namespace:     this.namespace,
      defaultTtlS:   AI_DEFAULT_TTL_S,
      implementation: "CacheLayerInterface (placeholder — not yet wired)",
    };
  }
}

module.exports = {
  CacheLayerInterface,
  AI_CACHE_NAMESPACE,
  AI_DEFAULT_TTL_S,
};
