/**
 * ai/core/DependencyRegistry.js
 *
 * Module Dependency Registry.
 *
 * Tracks declared dependencies between AI sub-modules and validates that all
 * declared dependencies are satisfied before a module is allowed to initialize.
 *
 * Responsibilities:
 *  - Accept dependency declarations: "moduleA requires [moduleB, moduleC]"
 *  - Track which modules have been marked as ready
 *  - Detect missing or circular dependencies (cycle detection via DFS)
 *  - Compute a safe initialization order (topological sort)
 *
 * This is infrastructure only — no business logic, no I/O, no side effects.
 */

"use strict";

class DependencyRegistry {
  constructor() {
    /** @type {Map<string, Set<string>>} moduleName → Set of dependency names */
    this._deps = new Map();
    /** @type {Set<string>} modules marked as initialized */
    this._ready = new Set();
  }

  // ── Registration ──────────────────────────────────────────────────────────

  /**
   * Declare that `moduleName` depends on each name in `dependencies`.
   * Safe to call multiple times — subsequent calls merge into the existing set.
   *
   * @param {string}   moduleName
   * @param {string[]} dependencies
   */
  declare(moduleName, dependencies = []) {
    if (typeof moduleName !== "string" || !moduleName) {
      throw new TypeError("DependencyRegistry: moduleName must be a non-empty string");
    }
    if (!this._deps.has(moduleName)) {
      this._deps.set(moduleName, new Set());
    }
    for (const dep of dependencies) {
      this._deps.get(moduleName).add(dep);
    }
  }

  /**
   * Mark a module as initialized and ready for dependents.
   * @param {string} moduleName
   */
  markReady(moduleName) {
    this._ready.add(moduleName);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /**
   * Returns true if all declared dependencies of `moduleName` are ready.
   * @param {string} moduleName
   * @returns {boolean}
   */
  canInitialize(moduleName) {
    const deps = this._deps.get(moduleName);
    if (!deps) return true; // no declared deps → can always init
    for (const dep of deps) {
      if (!this._ready.has(dep)) return false;
    }
    return true;
  }

  /**
   * Return list of un-satisfied dependencies for a module.
   * @param {string} moduleName
   * @returns {string[]}
   */
  missingDependencies(moduleName) {
    const deps = this._deps.get(moduleName);
    if (!deps) return [];
    return [...deps].filter(d => !this._ready.has(d));
  }

  /**
   * Compute a topological initialization order for all registered modules.
   * Throws if a circular dependency is detected.
   *
   * @returns {string[]}  Module names in safe initialization order.
   */
  initializationOrder() {
    const visited = new Set();
    const inStack = new Set();
    const order   = [];

    const visit = (node) => {
      if (inStack.has(node)) {
        throw new Error(`DependencyRegistry: circular dependency detected involving "${node}"`);
      }
      if (visited.has(node)) return;

      inStack.add(node);
      const deps = this._deps.get(node) || new Set();
      for (const dep of deps) {
        visit(dep);
      }
      inStack.delete(node);
      visited.add(node);
      order.push(node);
    };

    for (const moduleName of this._deps.keys()) {
      visit(moduleName);
    }
    return order;
  }

  /**
   * Return a plain-object snapshot for diagnostics.
   * @returns {Object}
   */
  snapshot() {
    const result = {};
    for (const [mod, deps] of this._deps.entries()) {
      result[mod] = {
        dependencies: [...deps],
        ready:        this._ready.has(mod),
        missing:      this.missingDependencies(mod),
      };
    }
    return result;
  }

  /** Remove all registrations. Useful for test isolation. */
  clear() {
    this._deps.clear();
    this._ready.clear();
  }
}

const dependencyRegistry = new DependencyRegistry();

module.exports = { DependencyRegistry, dependencyRegistry };
