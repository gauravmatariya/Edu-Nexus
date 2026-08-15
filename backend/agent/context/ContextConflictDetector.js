/**
 * agent/context/ContextConflictDetector.js — Context Conflict & Ambiguity Detector
 *
 * Detects cases where the user's message refers to a different entity
 * than what is currently in trusted context.
 *
 * Examples:
 *   current_page = Data Manager | user says "open notifications"  → PAGE_CONFLICT
 *   current_module = research   | user says "the finance module"   → MODULE_CONFLICT
 *   no module selected          | user says "fill this form"        → MODULE_UNKNOWN
 *
 * This is NOT an LLM call — purely deterministic pattern matching.
 *
 * Usage:
 *   const conflict = ContextConflictDetector.check(context, userMessage);
 *   if (conflict.hasConflict) {
 *     // agent should handle clarification
 *   }
 */

"use strict";

// ── Conflict Types ────────────────────────────────────────────────────────
const CONFLICT_TYPES = Object.freeze({
  NONE:            "NONE",
  MODULE_CONFLICT: "MODULE_CONFLICT",    // User refers to different module than current
  MODULE_UNKNOWN:  "MODULE_UNKNOWN",     // Action requires module but none selected
  FORM_UNKNOWN:    "FORM_UNKNOWN",       // Action requires form but none selected
  PAGE_MISMATCH:   "PAGE_MISMATCH",      // User intent doesn't match current page
  YEAR_CONFLICT:   "YEAR_CONFLICT",      // User mentions different academic year
});

// ── Keyword sets for conflict detection ───────────────────────────────────
const MODULE_KEYWORDS = [
  "module", "form", "fill", "bharo", "complete", "karo", "submit", "jama",
  "incomplete", "pending", "record",
];

const FORM_ACTION_KEYWORDS = [
  "fill", "bharo", "complete", "submit", "jama",
  "autofill", "auto fill",
];

const YEAR_PATTERN = /\b(20\d{2}[-–/]?\d{2,4}|\d{4}[-–]\d{2})\b/;

// ─────────────────────────────────────────────────────────────────────────────
// ContextConflictDetector
// ─────────────────────────────────────────────────────────────────────────────
class ContextConflictDetector {
  /**
   * Check for conflicts between current context and user message.
   *
   * @param {object} context  — AgentContext / ContextSnapshot
   * @param {string} message  — User's raw message
   * @returns {{
   *   hasConflict: boolean,
   *   conflictType: string,
   *   severity: "low"|"medium"|"high",
   *   suggestion: string|null,
   *   details: object
   * }}
   */
  static check(context, message) {
    if (!message || typeof message !== "string") {
      return noConflict();
    }

    const msg  = message.toLowerCase().trim();
    const loc  = context.location || {};
    const stat = context.contextStatus || {};

    // ── Check 1: Module-requiring action without a selected module ───────────
    const wantsModuleAction = FORM_ACTION_KEYWORDS.some(kw => msg.includes(kw));

    if (wantsModuleAction && stat.moduleId === "UNKNOWN") {
      return {
        hasConflict:  true,
        conflictType: CONFLICT_TYPES.MODULE_UNKNOWN,
        severity:     "medium",
        suggestion:   "Which module would you like to work with?",
        details: {
          userWants: "form_action",
          currentModule: null,
        },
      };
    }

    // ── Check 2: Form-requiring action without a selected form ───────────────
    const wantsFormFill = FORM_ACTION_KEYWORDS.some(kw => msg.includes(kw));

    if (wantsFormFill && stat.formId === "UNKNOWN" && stat.moduleId === "KNOWN") {
      return {
        hasConflict:  true,
        conflictType: CONFLICT_TYPES.FORM_UNKNOWN,
        severity:     "low",
        suggestion:   `Which form in the current module would you like to fill?`,
        details: {
          userWants:     "form_fill",
          currentModule: loc.moduleId,
          currentForm:   null,
        },
      };
    }

    // ── Check 3: Year conflict ─────────────────────────────────────────────
    const yearMatch = msg.match(YEAR_PATTERN);
    if (yearMatch && loc.academicYear) {
      const mentionedYear = yearMatch[0];
      // Only flag if clearly different (e.g. "2025-26" vs current "2026-27")
      if (!loc.academicYear.includes(mentionedYear) && !mentionedYear.includes(loc.academicYear)) {
        return {
          hasConflict:  true,
          conflictType: CONFLICT_TYPES.YEAR_CONFLICT,
          severity:     "low",
          suggestion:   `Your current academic year is ${loc.academicYear}. Did you mean that, or the year ${mentionedYear}?`,
          details: {
            currentYear:  loc.academicYear,
            mentionedYear,
          },
        };
      }
    }

    return noConflict();
  }

  /**
   * Build a clarification prompt for the conflict.
   * This is what the orchestrator should say to the user when hasConflict is true.
   */
  static buildClarificationPrompt(conflict) {
    if (!conflict.hasConflict) return null;
    return conflict.suggestion || "Could you clarify what you mean?";
  }
}

function noConflict() {
  return {
    hasConflict:  false,
    conflictType: CONFLICT_TYPES.NONE,
    severity:     "none",
    suggestion:   null,
    details:      {},
  };
}

module.exports = { ContextConflictDetector, CONFLICT_TYPES };
