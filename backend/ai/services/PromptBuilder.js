/**
 * ai/services/PromptBuilder.js
 *
 * Prompt Builder — Interface Contract.
 *
 * Assembles AI provider prompts from templates, user input, and
 * NAAC document context. Responsible for context window management
 * (token budgeting) to prevent exceeding provider limits.
 *
 * CURRENT STATUS: Interface contract defined. Implementation pending.
 *
 * @phase phase-2
 */

"use strict";

class PromptBuilder {
  constructor() {
    this._templates = new Map();
  }

  /**
   * Register a named prompt template.
   *
   * @param {string} id        Template identifier
   * @param {string} template  Template string with {{variable}} placeholders
   */
  registerTemplate(id, template) {  // eslint-disable-line no-unused-vars
    throw new Error("PromptBuilder.registerTemplate(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Build a finalized prompt string for a given template and variable values.
   *
   * @param {string} templateId
   * @param {Record<string, string>} variables  Values for template placeholders
   * @param {Object[]} [contextDocuments]        NAAC documents to inject as context
   * @returns {Promise<string>}  The assembled prompt string
   */
  async build(templateId, variables, contextDocuments = []) {  // eslint-disable-line no-unused-vars
    throw new Error("PromptBuilder.build(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Estimate the token count of the assembled prompt.
   * Used for context window budgeting before calling a provider.
   *
   * @param {string} prompt
   * @returns {number}  Estimated token count
   */
  estimateTokens(prompt) {  // eslint-disable-line no-unused-vars
    throw new Error("PromptBuilder.estimateTokens(): Not yet implemented. Pending phase-2 approval.");
  }
}

module.exports = { PromptBuilder };
