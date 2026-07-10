/**
 * ai/core/FeatureDiscovery.js
 *
 * AI Feature Discovery System.
 *
 * Reads the current FeatureFlags and environment configuration to determine
 * which AI capabilities are available at runtime. Populates the CapabilityRegistry
 * with the correct enabled state for each known capability.
 *
 * This is the single source of truth for "what can the AI module do right now?".
 * It is intentionally read-only — it discovers, it does not enable or disable
 * features by itself; that is controlled by FeatureFlags and env variables.
 */

"use strict";

const { AI_COPILOT_FEATURE_FLAGS } = require("../config/FeatureFlags");
const { capabilityRegistry }       = require("./CapabilityRegistry");

/**
 * The canonical list of all AI capabilities the system will eventually support.
 * `enabled` is derived at discover-time from FeatureFlags, not hardcoded here.
 */
const CAPABILITY_MANIFEST = [
  {
    id:          "chat",
    label:       "Conversational Chat",
    description: "Allows users to have multi-turn conversations with the AI NAAC Copilot.",
    provider:    null,
    phase:       "phase-2",
  },
  {
    id:          "document-analysis",
    label:       "Document Analysis",
    description: "Analyses uploaded NAAC documents and extracts structured insights.",
    provider:    null,
    phase:       "phase-2",
  },
  {
    id:          "recommendations",
    label:       "NAAC Recommendations",
    description: "Generates improvement recommendations based on activity data.",
    provider:    null,
    phase:       "phase-2",
  },
  {
    id:          "embeddings",
    label:       "Semantic Embeddings",
    description: "Creates vector embeddings of NAAC documents for similarity search.",
    provider:    null,
    phase:       "phase-3",
  },
  {
    id:          "telemetry",
    label:       "Usage Telemetry",
    description: "Collects anonymised usage metrics for AI feature improvement.",
    provider:    null,
    phase:       "phase-2",
  },
];

class FeatureDiscovery {
  constructor() {
    this._discovered = false;
  }

  /**
   * Run discovery: register all capabilities into the CapabilityRegistry
   * with the correct enabled state derived from current feature flags.
   *
   * Idempotent — subsequent calls are a no-op unless `reset` is true.
   *
   * @param {{ reset?: boolean }} [options]
   */
  discover({ reset = false } = {}) {
    if (this._discovered && !reset) return;

    if (reset) capabilityRegistry.clear();

    const flagMap = {
      "chat":              AI_COPILOT_FEATURE_FLAGS.chatEnabled,
      "document-analysis": AI_COPILOT_FEATURE_FLAGS.documentAnalysisEnabled,
      "recommendations":   AI_COPILOT_FEATURE_FLAGS.recommendationsEnabled,
      "embeddings":        AI_COPILOT_FEATURE_FLAGS.embeddingsEnabled,
      "telemetry":         AI_COPILOT_FEATURE_FLAGS.telemetryEnabled,
    };

    for (const cap of CAPABILITY_MANIFEST) {
      const enabled = Boolean(flagMap[cap.id]);
      try {
        capabilityRegistry.register({ ...cap, enabled });
      } catch {
        // Already registered (reset=false path should not reach here)
        capabilityRegistry.setEnabled(cap.id, enabled);
      }
    }

    this._discovered = true;
  }

  /**
   * Returns the discovery result summary (for health checks and diagnostics).
   * @returns {{ total: number, enabled: number, capabilities: Array }}
   */
  summary() {
    const all     = capabilityRegistry.all();
    const enabled = capabilityRegistry.enabled();
    return {
      total:        all.length,
      enabled:      enabled.length,
      capabilities: capabilityRegistry.snapshot(),
    };
  }
}

const featureDiscovery = new FeatureDiscovery();

module.exports = { FeatureDiscovery, featureDiscovery, CAPABILITY_MANIFEST };
