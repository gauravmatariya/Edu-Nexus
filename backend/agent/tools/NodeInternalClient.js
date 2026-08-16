/**
 * agent/tools/NodeInternalClient.js — Secure Node Internal API Client
 *
 * Step 4: Used by registered tools to call Node's own internal endpoints.
 *
 * Design:
 *   - All calls go to /internal/ai/* (internal-only routes)
 *   - Uses x-internal-api-key header (same secret as AI_ENGINE_API_KEY)
 *   - Validates HTTP status codes before returning
 *   - Enforces per-call timeout (configurable, default 8s)
 *   - Retries ONLY on network errors (ECONNREFUSED, ETIMEDOUT)
 *   - NEVER retries on 4xx (auth failure, permission denied, not found)
 *   - Sanitizes error messages before propagation (no internal stack dumps)
 *   - Never logs request bodies (they contain user_context)
 *
 * Usage:
 *   const client = new NodeInternalClient();
 *   const result = await client.post("/internal/ai/module/list", payload);
 */

"use strict";

const axios  = require("axios");
const logger = require("../../utils/logger");

const DEFAULT_TIMEOUT_MS = parseInt(process.env.AI_TOOL_DEFAULT_TIMEOUT_MS, 10) || 8000;
const MAX_RETRIES        = 1; // Only one retry for transient network errors

// ── Internal API key ──────────────────────────────────────────────────────
function getInternalApiKey() {
  // Use dedicated internal key if set; otherwise fall back to AI_ENGINE_API_KEY
  return (
    process.env.INTERNAL_AI_API_KEY ||
    process.env.AI_ENGINE_API_KEY   ||
    ""
  );
}

// ── Base URL ──────────────────────────────────────────────────────────────
function getNodeBaseUrl() {
  return (
    process.env.NODE_INTERNAL_URL ||
    `http://127.0.0.1:${process.env.PORT || 5000}`
  );
}

// ── Retryable network error codes ─────────────────────────────────────────
const RETRYABLE_CODES = new Set(["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ECONNRESET"]);

class NodeInternalClient {
  constructor(timeoutMs = DEFAULT_TIMEOUT_MS) {
    this._timeoutMs = timeoutMs;
    this._baseUrl   = getNodeBaseUrl();
    this._apiKey    = getInternalApiKey();

    if (!this._apiKey) {
      logger.warn("[NodeInternalClient] No internal API key configured — internal calls may fail");
    }
  }

  /**
   * POST to a Node internal endpoint.
   *
   * @param {string} path    — e.g. "/internal/ai/module/list"
   * @param {object} body    — Request payload (contains user_context, input)
   * @returns {Promise<object>} — Parsed response.data
   * @throws {Error} with .statusCode and .isNodeClientError=true
   */
  async post(path, body) {
    const url = `${this._baseUrl}${path}`;
    let lastErr;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const response = await axios.post(url, body, {
          timeout: this._timeoutMs,
          headers: {
            "Content-Type":        "application/json",
            "x-internal-api-key":  this._apiKey,
          },
          // Never follow redirects for internal calls
          maxRedirects: 0,
        });

        return response.data;

      } catch (err) {
        lastErr = err;

        // 4xx errors are NOT retried — they signal auth/perm/validation failures
        if (err.response) {
          const status = err.response.status;
          const detail = err.response.data?.error || err.response.data?.message || "Internal API error";

          const nodeErr = new Error(`NodeInternalClient: ${path} returned ${status}: ${detail}`);
          nodeErr.isNodeClientError = true;
          nodeErr.statusCode        = status;
          nodeErr.detail            = detail;
          throw nodeErr;
        }

        // Network error — retry only if retryable and not last attempt
        const code = err.code || "";
        if (!RETRYABLE_CODES.has(code) || attempt >= MAX_RETRIES) {
          break;
        }

        logger.warn("[NodeInternalClient] Retrying after network error", {
          path,
          attempt,
          code,
        });

        // Brief backoff before retry
        await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
      }
    }

    // Network failure after retries
    const netErr = new Error(
      `NodeInternalClient: ${path} unreachable — ${lastErr?.code || lastErr?.message || "network error"}`
    );
    netErr.isNodeClientError = true;
    netErr.statusCode        = 503;
    throw netErr;
  }
}

// ── Singleton instance ────────────────────────────────────────────────────
const nodeClient = new NodeInternalClient();

module.exports = { NodeInternalClient, nodeClient };
