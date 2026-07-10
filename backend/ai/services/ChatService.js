/**
 * ai/services/ChatService.js
 *
 * Chat Service — Interface Contract.
 *
 * Orchestrates multi-turn AI conversations for the NAAC Copilot.
 * Coordinates: SessionManager, ConversationStateManager, ContextService,
 * PromptBuilder, and the ProviderAdapter.
 *
 * CURRENT STATUS: Interface contract defined. Implementation pending.
 * This class must NOT be instantiated until a ProviderAdapter is wired
 * in an approved AI phase.
 *
 * @phase phase-2
 */

"use strict";

class ChatService {
  /**
   * @param {Object} deps  Injected dependencies (provided by ServiceLocator)
   * @param {import('./SessionManager').SessionManager}           deps.sessionManager
   * @param {import('./ConversationStateManager').ConversationStateManager} deps.conversationStateManager
   * @param {import('./ContextService').ContextService}           deps.contextService
   * @param {import('./PromptBuilder').PromptBuilder}             deps.promptBuilder
   * @param {import('../infrastructure/ProviderAdapter').ProviderAdapter} deps.providerAdapter
   */
  constructor(deps = {}) {
    this._deps        = deps;
    this._initialized = false;
  }

  /**
   * Initialize the service and validate that all dependencies are present.
   * Must be called before any generate() calls.
   * @returns {Promise<void>}
   * @throws {Error} If required dependencies are missing.
   */
  async initialize() {
    // TODO (phase-2): Validate deps, connect to provider, warm up session pool.
    throw new Error("ChatService.initialize(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Generate an AI response for a user message within a session.
   *
   * @param {Object} params
   * @param {string} params.sessionId   Active session identifier
   * @param {string} params.message     User's message
   * @param {Object} [params.context]   NAAC document context for grounding
   * @returns {Promise<import('../types/copilotTypes').AIResponse>}
   */
  async generate(params) {  // eslint-disable-line no-unused-vars
    throw new Error("ChatService.generate(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Stream an AI response token-by-token (for future streaming support).
   *
   * @param {Object}   params
   * @param {Function} params.onToken  Called with each token as it arrives
   * @returns {Promise<void>}
   */
  async stream(params) {   // eslint-disable-line no-unused-vars
    throw new Error("ChatService.stream(): Not yet implemented. Pending phase-3 approval.");
  }
}

module.exports = { ChatService };
