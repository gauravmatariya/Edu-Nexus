/**
 * ai/services/RecommendationService.js
 *
 * Recommendation Service — Interface Contract.
 *
 * Generates NAAC improvement recommendations based on an institute's
 * current activity data, submitted modules, and historical performance.
 *
 * CURRENT STATUS: Interface contract defined. Implementation pending.
 *
 * @phase phase-2
 */

"use strict";

class RecommendationService {
  /**
   * Generate NAAC improvement recommendations for a specific institute.
   *
   * @param {Object} params
   * @param {string} params.instituteName       Institute to generate recs for
   * @param {string[]} [params.naacSectionKeys] Limit to specific NAAC sections
   * @param {number}  [params.maxSuggestions=5] Maximum number of suggestions
   * @returns {Promise<import('../types/copilotTypes').Suggestion[]>}
   */
  async generate(params) {  // eslint-disable-line no-unused-vars
    throw new Error("RecommendationService.generate(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Score an institute's current status against NAAC grading criteria.
   *
   * @param {string} instituteName
   * @returns {Promise<Object>}  Score breakdown by NAAC criterion
   */
  async scoreInstitute(instituteName) {  // eslint-disable-line no-unused-vars
    throw new Error("RecommendationService.scoreInstitute(): Not yet implemented. Pending phase-2 approval.");
  }

  /**
   * Explain why a specific recommendation was made (audit trail).
   *
   * @param {string} recommendationId
   * @returns {Promise<Object>}  Explanation with evidence references
   */
  async explain(recommendationId) {  // eslint-disable-line no-unused-vars
    throw new Error("RecommendationService.explain(): Not yet implemented. Pending phase-2 approval.");
  }
}

module.exports = { RecommendationService };
