/**
 * agent/providers/AIProvider.js — Abstract AI Provider Interface
 *
 * Defines the contract every AI provider must implement.
 * All concrete providers extend this class.
 *
 * Supported capabilities (each provider declares which it supports):
 *   generate()          — Standard text completion
 *   stream()            — Streaming text completion
 *   generateStructured()— Structured / JSON output
 */

"use strict";

class AIProvider {
  /**
   * @param {string} name     — Provider identifier (e.g. "groq", "python_backend")
   * @param {object} options
   * @param {string} options.model    — Model name/ID
   * @param {number} [options.timeout]— Request timeout in ms
   */
  constructor(name, options = {}) {
    this.name    = name;
    this.model   = options.model   || null;
    this.timeout = options.timeout || 30000;

    // Capabilities this provider supports
    this.capabilities = {
      generate:           false,
      stream:             false,
      generateStructured: false,
      toolCalling:        false,
    };
  }

  /**
   * Generate a text response.
   *
   * @param {object} params
   * @param {Array}  params.messages  — [{ role, content }]
   * @param {string} [params.system]  — System prompt (if not in messages)
   * @param {object} [params.options] — Provider-specific options
   * @returns {Promise<{ text: string, usage?: object, model?: string }>}
   */
  async generate(params) {
    throw new Error(`${this.name}: generate() not implemented`);
  }

  /**
   * Generate structured (JSON) output.
   *
   * @param {object} params
   * @param {Array}  params.messages
   * @param {object} params.schema   — Expected output schema hint
   * @returns {Promise<{ data: object, text: string }>}
   */
  async generateStructured(params) {
    throw new Error(`${this.name}: generateStructured() not implemented`);
  }

  /**
   * Stream a text response (future use).
   * @param {object} params
   * @returns {AsyncGenerator<string>}
   */
  async *stream(params) {
    throw new Error(`${this.name}: stream() not implemented`);
  }

  /**
   * Check if this provider is currently healthy/reachable.
   * @returns {Promise<boolean>}
   */
  async healthCheck() {
    return true; // Optimistic default — override in concrete providers
  }

  /**
   * Human-readable descriptor for logging.
   */
  toString() {
    return `AIProvider(${this.name}, model=${this.model})`;
  }
}

module.exports = { AIProvider };
