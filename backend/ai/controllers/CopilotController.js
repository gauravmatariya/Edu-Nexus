/**
 * ai/controllers/CopilotController.js
 *
 * Copilot Controller — Interface Contract.
 *
 * Request orchestration boundary between Express route handlers and AI services.
 * Responsible for: deserializing requests, calling the appropriate services,
 * and producing standardized response objects consumed by ResponseValidator.
 *
 * CURRENT STATUS: Interface contract defined. Implementation pending.
 * No methods may be called until ChatService and related services are wired
 * in an approved AI phase.
 *
 * @phase phase-2
 */

"use strict";

class CopilotController {
  /**
   * @param {Object} services  Injected AI services (provided by ServiceLocator)
   * @param {import('../services/ChatService').ChatService}               services.chatService
   * @param {import('../services/RecommendationService').RecommendationService} services.recommendationService
   * @param {import('../services/DocumentAnalyzer').DocumentAnalyzer}    services.documentAnalyzer
   */
  constructor(services = {}) {
    this._services = services;
  }

  /**
   * Handle a chat request.
   * Maps to: POST /api/ai/chat
   *
   * @param {import('express').Request}  req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  async chat(req, res, next) {  // eslint-disable-line no-unused-vars
    next(new Error("CopilotController.chat(): Not yet implemented. Pending phase-2 approval."));
  }

  /**
   * Handle a recommendations request.
   * Maps to: GET /api/ai/recommendations
   */
  async recommendations(req, res, next) {  // eslint-disable-line no-unused-vars
    next(new Error("CopilotController.recommendations(): Not yet implemented. Pending phase-2 approval."));
  }

  /**
   * Handle a document analysis request.
   * Maps to: POST /api/ai/analyze
   */
  async analyzeDocument(req, res, next) {  // eslint-disable-line no-unused-vars
    next(new Error("CopilotController.analyzeDocument(): Not yet implemented. Pending phase-2 approval."));
  }
}

module.exports = { CopilotController };
