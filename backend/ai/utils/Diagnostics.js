/**
 * ai/utils/Diagnostics.js
 *
 * Diagnostics Utility (AI Module Only).
 *
 * Produces a comprehensive snapshot of the AI module's internal state for
 * debugging, monitoring, and support purposes.
 *
 * SECURITY: All diagnostic output is sanitized before exposure.
 *  - No secrets, API keys, or env var values
 *  - No user data or conversation content
 *  - No internal stack traces
 *  - Suitable for logging to an internal dashboard or CI checks
 *
 * Usage: Call `diagnostics.snapshot()` to get a full system picture.
 */

"use strict";

const { lifecycleManager }      = require("../core/LifecycleManager");
const { versionManager }        = require("../core/VersionManager");
const { featureDiscovery }      = require("../core/FeatureDiscovery");
const { dependencyRegistry }    = require("../core/DependencyRegistry");
const { metricsCollector }      = require("./MetricsCollector");
const { healthCollector }       = require("./HealthCollector");
const { configurationManager }  = require("../core/ConfigurationManager");

class Diagnostics {
  /**
   * Produce a synchronous, point-in-time snapshot of the AI module.
   * Safe to call at any lifecycle state.
   *
   * @returns {Object}
   */
  snapshot() {
    return {
      capturedAt:   new Date().toISOString(),
      version:      versionManager.snapshot(),
      lifecycle:    lifecycleManager.status(),
      config:       this._safeConfig(),
      capabilities: featureDiscovery.summary(),
      dependencies: dependencyRegistry.snapshot(),
      metrics:      metricsCollector.snapshot(),
    };
  }

  /**
   * Collect health status from all registered components.
   * Async — awaits all health checks.
   *
   * @returns {Promise<Object>}
   */
  async healthSnapshot() {
    const health = await healthCollector.collect();
    return {
      capturedAt:  new Date().toISOString(),
      ...health,
    };
  }

  /**
   * Return a sanitized view of the current configuration.
   * Strips provider credentials and nulls — shows only structural info.
   */
  _safeConfig() {
    return {
      moduleId:            configurationManager.get("moduleId"),
      displayName:         configurationManager.get("displayName"),
      enabled:             configurationManager.get("enabled"),
      provider:            configurationManager.get("provider") ? "[SET]" : null,
      apiBaseUrl:          configurationManager.get("apiBaseUrl") ? "[SET]" : null,
      requestTimeoutMs:    configurationManager.get("requestTimeoutMs"),
      maxContextDocuments: configurationManager.get("maxContextDocuments"),
    };
  }

  /**
   * Format the snapshot as a human-readable string (for console/log output).
   * @returns {string}
   */
  format() {
    const snap = this.snapshot();
    const lines = [
      "═══════════════════════════════════════════",
      " AI NAAC Copilot — Diagnostics Snapshot",
      "═══════════════════════════════════════════",
      `  Captured At : ${snap.capturedAt}`,
      `  Version     : ${snap.version.infrastructure}`,
      `  Phase       : ${snap.version.phase}`,
      `  Lifecycle   : ${snap.lifecycle.state}`,
      `  Enabled     : ${snap.config.enabled}`,
      `  Provider    : ${snap.config.provider || "not configured"}`,
      "",
      "  Capabilities:",
      ...snap.capabilities.capabilities.map(
        c => `    [${c.enabled ? "ON " : "OFF"}] ${c.id} (${c.phase})`
      ),
      "",
      "  Metrics:",
      `    Requests   : ${snap.metrics.counters.requestsTotal}`,
      `    Errors     : ${snap.metrics.counters.requestsFailed}`,
      `    Cache hits : ${snap.metrics.counters.cacheHits}`,
      "═══════════════════════════════════════════",
    ];
    return lines.join("\n");
  }
}

const diagnostics = new Diagnostics();

module.exports = { Diagnostics, diagnostics };
