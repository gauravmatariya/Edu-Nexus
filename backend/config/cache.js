/**
 * config/cache.js — Shared in-memory cache singleton.
 *
 * Provides a single NodeCache instance used across all route modules so that:
 *  - Memory is shared (no duplicate entries)
 *  - `flushAll()` in one module clears related caches in others
 *  - Consistent TTLs and a clean cache-aside helper
 *
 * Usage:
 *   const cache = require("../config/cache");
 *   cache.get("key");
 *   cache.set("key", value, ttl);
 *   const data = await cache.getOrSet("key", ttl, async () => fetchFromDB());
 *   cache.invalidatePrefix("stats_");
 */

const NodeCache = require("node-cache");

// Single shared instance — checkperiod runs every 60s to purge expired keys
const cache = new NodeCache({ stdTTL: 60, checkperiod: 60 });

/**
 * getOrSet — Cache-aside pattern.
 *
 * Returns cached value if it exists; otherwise calls `fetchFn()`,
 * stores the result with the given TTL, and returns it.
 *
 * @param {string} key   Cache key
 * @param {number} ttl   Time-to-live in seconds
 * @param {Function} fetchFn  Async function that produces the value
 * @returns {Promise<*>}
 */
cache.getOrSet = async function (key, ttl, fetchFn) {
  const cached = this.get(key);
  if (cached !== undefined) return cached;

  const value = await fetchFn();
  this.set(key, value, ttl);
  return value;
};

/**
 * invalidatePrefix — Delete all keys that start with a given prefix.
 *
 * Useful for flushing a category of cached data (e.g. all "stats_*" keys
 * after a write, or all "modules_*" keys after a module create/delete).
 *
 * @param {string} prefix
 */
cache.invalidatePrefix = function (prefix) {
  const keys = this.keys().filter((k) => k.startsWith(prefix));
  if (keys.length > 0) this.del(keys);
};

module.exports = cache;
