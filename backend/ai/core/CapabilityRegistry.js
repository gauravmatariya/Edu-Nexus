/**
 * ai/core/CapabilityRegistry.js
 *
 * Capability Registry.
 *
 * A central directory that records what AI capabilities are available in the
 * system, whether each is currently enabled, and which provider/adapter
 * implements it. Other modules query this registry to discover what the AI
 * module can do before attempting to invoke a service.
 *
 * Capabilities are purely descriptive at this infrastructure phase —
 * none are wired to actual AI providers yet.
 */

"use strict";

/**
 * @typedef {Object} CapabilityDescriptor
 * @property {string}   id          Unique capability identifier (e.g. "chat", "embedding")
 * @property {string}   label       Human-readable label
 * @property {string}   description Short description of what the capability does
 * @property {boolean}  enabled     Whether the capability is currently available
 * @property {string|null} provider Name of the provider/adapter that implements it (null = not yet wired)
 * @property {string}   phase       Earliest phase this capability will be wired (e.g. "phase-2")
 */

class CapabilityRegistry {
  constructor() {
    /** @type {Map<string, CapabilityDescriptor>} */
    this._capabilities = new Map();
  }

  // ── Registration ──────────────────────────────────────────────────────────

  /**
   * Register a capability descriptor.
   * Throws if a capability with the same id is already registered.
   *
   * @param {CapabilityDescriptor} descriptor
   */
  register(descriptor) {
    if (!descriptor || typeof descriptor.id !== "string" || !descriptor.id) {
      throw new TypeError("CapabilityRegistry: descriptor.id must be a non-empty string");
    }
    if (this._capabilities.has(descriptor.id)) {
      throw new Error(`CapabilityRegistry: capability "${descriptor.id}" is already registered`);
    }
    this._capabilities.set(descriptor.id, Object.freeze({ ...descriptor }));
  }

  /**
   * Update the `enabled` state of an existing capability.
   * Used by FeatureDiscovery when environment/flags change.
   *
   * @param {string}  id
   * @param {boolean} enabled
   */
  setEnabled(id, enabled) {
    const cap = this._capabilities.get(id);
    if (!cap) throw new Error(`CapabilityRegistry: unknown capability "${id}"`);
    this._capabilities.set(id, Object.freeze({ ...cap, enabled }));
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /**
   * Returns the descriptor for a capability, or undefined.
   * @param {string} id
   * @returns {CapabilityDescriptor|undefined}
   */
  get(id) {
    return this._capabilities.get(id);
  }

  /** @returns {boolean} */
  isEnabled(id) {
    const cap = this._capabilities.get(id);
    return cap ? cap.enabled : false;
  }

  /**
   * Returns all registered capability descriptors.
   * @returns {CapabilityDescriptor[]}
   */
  all() {
    return Array.from(this._capabilities.values());
  }

  /**
   * Returns only enabled capabilities.
   * @returns {CapabilityDescriptor[]}
   */
  enabled() {
    return this.all().filter(c => c.enabled);
  }

  /**
   * Returns a diagnostics-safe snapshot (no secrets, no internal state).
   * @returns {Object}
   */
  snapshot() {
    return this.all().map(({ id, label, enabled, phase, provider }) => ({
      id, label, enabled, phase, provider,
    }));
  }

  /** Remove all registrations. Useful for test isolation. */
  clear() {
    this._capabilities.clear();
  }
}

const capabilityRegistry = new CapabilityRegistry();

module.exports = { CapabilityRegistry, capabilityRegistry };
