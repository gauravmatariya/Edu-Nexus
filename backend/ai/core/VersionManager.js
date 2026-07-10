/**
 * ai/core/VersionManager.js
 *
 * AI Module Version Manager.
 *
 * Tracks the semantic version of the AI infrastructure module and the
 * API contract version it implements. Provides a single canonical source
 * of version information for health checks, diagnostics, and future
 * provider adapter compatibility checks.
 *
 * No business logic — purely informational metadata management.
 */

"use strict";

const AI_MODULE_VERSION = Object.freeze({
  /**
   * Semantic version of the AI infrastructure itself.
   * Increment MINOR when new infrastructure components are added.
   * Increment MAJOR when the public interface changes breaking existing callers.
   */
  infrastructure: "1.3.0",

  /**
   * The API contract version exposed to the frontend / provider adapters.
   * null until the first API endpoints are defined in an approved phase.
   */
  apiContract: null,

  /**
   * Phase tag for tracking which delivery phase this version corresponds to.
   */
  phase: "phase-1-step-3",

  /**
   * Minimum Node.js version required by the AI module.
   */
  minNodeVersion: "18.0.0",
});

class VersionManager {
  /**
   * Returns the full version info object (immutable).
   * @returns {Object}
   */
  getVersionInfo() {
    return AI_MODULE_VERSION;
  }

  /**
   * Returns just the infrastructure semver string.
   * @returns {string}
   */
  getInfrastructureVersion() {
    return AI_MODULE_VERSION.infrastructure;
  }

  /**
   * Returns the API contract version (null if not yet defined).
   * @returns {string|null}
   */
  getApiContractVersion() {
    return AI_MODULE_VERSION.apiContract;
  }

  /**
   * Checks whether the currently running Node.js version meets the minimum.
   * @returns {{ compatible: boolean, current: string, minimum: string }}
   */
  checkNodeCompatibility() {
    const current = process.versions.node;
    const [curMajor] = current.split(".").map(Number);
    const [minMajor] = AI_MODULE_VERSION.minNodeVersion.split(".").map(Number);
    return {
      compatible: curMajor >= minMajor,
      current,
      minimum: AI_MODULE_VERSION.minNodeVersion,
    };
  }

  /**
   * Returns a diagnostics-safe version snapshot.
   * @returns {Object}
   */
  snapshot() {
    return {
      ...AI_MODULE_VERSION,
      nodeCompatibility: this.checkNodeCompatibility(),
    };
  }
}

const versionManager = new VersionManager();

module.exports = { VersionManager, versionManager, AI_MODULE_VERSION };
