/**
 * agent/intent/IntentClassifier.js — Request Intent + Complexity Classifier
 *
 * Classifies every incoming user message with:
 *   1. intent    — Type of request (GENERAL_CHAT, DATA_QUERY, etc.)
 *   2. complexity — Routing complexity (SIMPLE, MODERATE, COMPLEX, CRITICAL)
 *   3. confidence — 0.0 – 1.0
 *   4. requiresTools — Whether tool calling is needed
 *   5. requiresConfirmation — Whether a user confirmation step is needed
 *
 * Classification Strategy:
 *   - Fast deterministic rules for SIMPLE cases (no LLM call)
 *   - LLM-based classification for MODERATE/COMPLEX (uses GroqDirectProvider)
 *   - Fallback to GENERAL_CHAT + MODERATE if classification fails
 *
 * IMPORTANT: Confidence score does NOT bypass permissions.
 *   High confidence intent → agent still checks permissions before executing.
 */

"use strict";

const { GroqDirectProvider } = require("../providers/GroqDirectProvider");
const logger = require("../../utils/logger");

// ── Intent Types ──────────────────────────────────────────────────────────
const INTENTS = Object.freeze({
  GENERAL_CHAT:      "GENERAL_CHAT",
  EDUNEXUS_QUESTION: "EDUNEXUS_QUESTION",
  DATA_QUERY:        "DATA_QUERY",
  DATA_ANALYSIS:     "DATA_ANALYSIS",    // Step 3
  FORM_TASK:         "FORM_TASK",
  AUTOFILL_TASK:     "AUTOFILL_TASK",
  ANALYTICS_TASK:    "ANALYTICS_TASK",
  MODULE_TASK:       "MODULE_TASK",
  DOCUMENT_TASK:     "DOCUMENT_TASK",    // Step 3
  FILE_TASK:         "FILE_TASK",        // Step 3
  WORKFLOW_TASK:     "WORKFLOW_TASK",
  ACCOUNT_TASK:      "ACCOUNT_TASK",
  NOTIFICATION_TASK: "NOTIFICATION_TASK",// Step 3
  UNKNOWN:           "UNKNOWN",
});

// ── Complexity Levels ─────────────────────────────────────────────────────
const COMPLEXITY = Object.freeze({
  SIMPLE:   "SIMPLE",
  MODERATE: "MODERATE",
  COMPLEX:  "COMPLEX",
  CRITICAL: "CRITICAL",
});

// ── Deterministic Pattern Rules ───────────────────────────────────────────
// These are checked BEFORE any LLM call for speed.

const SIMPLE_PATTERNS = [
  /^(hi|hello|hey|namaste|namaskar|helo|hii|hiii|hai)[\s!.?]*$/i,
  /^(help|menu|what can you do|features)[\s?]*$/i,
  /^(thanks|thank you|shukriya|dhanyawad)[\s!.?]*$/i,
  /^(bye|goodbye|ok|okay|done|great|nice|perfect)[\s!.?]*$/i,
  /^.{1,20}$/,  // Very short messages (< 20 chars) treated as SIMPLE
];

const CRITICAL_PATTERNS = [
  /password|pasword|passwd/i,
  /change.*(password|credential|login)/i,
  /(delete|remove|destroy).*(all|everything|database|user)/i,
];

const DATA_QUERY_PATTERNS = [
  /\b(dekho|dikao|show|find|search|list|fetch|get|retrieve)\b.*\b(data|record|student|faculty|form|entry)\b/i,
  /\b(incomplete|missing|blank|empty)\b.*\b(record|form|data|entry)\b/i,
  /\b(kitne|how many|count|total)\b/i,
];

const FORM_PATTERNS = [
  /\b(form|fill|complete|bharo|submit|jama)\b/i,
  /\b(autofill|auto.fill|auto fill)\b/i,
];

const MODULE_PATTERNS = [
  /\b(module|add module|create module|new module|naaya|banao|create)\b/i,
];

const ANALYTICS_PATTERNS = [
  /\b(analytics|analysis|report|trend|chart|graph|accreditation|naac|nirf|nba)\b/i,
  /\b(analyze|analyse|report generate|report banao)\b/i,
];

const DOCUMENT_PATTERNS = [
  /\b(document|doc|pdf|upload|download|vault|certificate|letter)\b/i,
  /\b(attachment|annexure|appendix|scan|ocr)\b/i,
];

const FILE_PATTERNS = [
  /\b(excel|xlsx|csv|export|generate file|download file|file banao)\b/i,
  /\b(spreadsheet|workbook|table generate|export karo)\b/i,
];

const NOTIFICATION_PATTERNS = [
  /\b(notify|notification|alert|send message|remind|email|inform)\b/i,
  /\b(bhejo|inform karo|send karo|message karo)\b/i,
];

const DATA_ANALYSIS_PATTERNS = [
  /\b(analyze|analyse|identify missing|missing kya hai|gap analysis|pattern)\b/i,
  /\b(incomplete records|missing values|data quality|summarize data|data summary)\b/i,
];

const WORKFLOW_PATTERNS = [
  /\b(workflow|process|step by step|sab karo|poora karo|automation)\b/i,
];

// ── Intent Classifier ─────────────────────────────────────────────────────
class IntentClassifier {
  /**
   * Classify a user message.
   *
   * @param {string} message    — User's raw message
   * @param {object} [context]  — AgentContext (for context-aware classification)
   * @returns {Promise<{
   *   intent: string,
   *   complexity: string,
   *   confidence: number,
   *   requiresTools: boolean,
   *   requiresConfirmation: boolean
   * }>}
   */
  static async classify(message, context) {
    if (!message || typeof message !== "string") {
      return defaultResult(INTENTS.UNKNOWN, COMPLEXITY.SIMPLE);
    }

    const trimmed = message.trim();

    // ── Tier 1: CRITICAL security patterns ─────────────────────────────
    for (const pattern of CRITICAL_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          intent:               INTENTS.ACCOUNT_TASK,
          complexity:           COMPLEXITY.CRITICAL,
          confidence:           0.95,
          requiresTools:        false,
          requiresConfirmation: true,
        };
      }
    }

    // ── Tier 2: Deterministic SIMPLE patterns ───────────────────────────
    for (const pattern of SIMPLE_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          intent:               INTENTS.GENERAL_CHAT,
          complexity:           COMPLEXITY.SIMPLE,
          confidence:           0.98,
          requiresTools:        false,
          requiresConfirmation: false,
        };
      }
    }

    // ── Tier 3: Deterministic domain patterns ───────────────────────────
    const deterministicResult = checkDomainPatterns(trimmed);
    if (deterministicResult) {
      return deterministicResult;
    }

    // ── Tier 4: LLM-based classification for ambiguous inputs ───────────
    // Only if GROQ_API_KEY is configured — otherwise fall back to MODERATE GENERAL_CHAT
    try {
      return await llmClassify(trimmed, context);
    } catch (err) {
      logger.warn("[IntentClassifier] LLM classification failed, using fallback", {
        error: err.message,
      });
      return defaultResult(INTENTS.GENERAL_CHAT, COMPLEXITY.MODERATE);
    }
  }
}

// ── Deterministic domain check ─────────────────────────────────────────
function checkDomainPatterns(message) {
  if (DATA_QUERY_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.DATA_QUERY,
      complexity:           COMPLEXITY.MODERATE,
      confidence:           0.80,
      requiresTools:        true,
      requiresConfirmation: false,
    };
  }
  if (FORM_PATTERNS.some(p => p.test(message))) {
    const isAutofill = /\b(autofill|auto.fill)\b/i.test(message);
    return {
      intent:               isAutofill ? INTENTS.AUTOFILL_TASK : INTENTS.FORM_TASK,
      complexity:           COMPLEXITY.COMPLEX,
      confidence:           0.82,
      requiresTools:        true,
      requiresConfirmation: isAutofill,
    };
  }
  if (MODULE_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.MODULE_TASK,
      complexity:           COMPLEXITY.COMPLEX,
      confidence:           0.78,
      requiresTools:        true,
      requiresConfirmation: true,
    };
  }
  if (ANALYTICS_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.ANALYTICS_TASK,
      complexity:           COMPLEXITY.MODERATE,
      confidence:           0.80,
      requiresTools:        true,
      requiresConfirmation: false,
    };
  }
  if (FILE_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.FILE_TASK,
      complexity:           COMPLEXITY.COMPLEX,
      confidence:           0.78,
      requiresTools:        true,
      requiresConfirmation: false,
    };
  }
  if (DOCUMENT_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.DOCUMENT_TASK,
      complexity:           COMPLEXITY.MODERATE,
      confidence:           0.76,
      requiresTools:        true,
      requiresConfirmation: false,
    };
  }
  if (NOTIFICATION_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.NOTIFICATION_TASK,
      complexity:           COMPLEXITY.MODERATE,
      confidence:           0.75,
      requiresTools:        true,
      requiresConfirmation: true, // Sending messages requires confirmation
    };
  }
  if (DATA_ANALYSIS_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.DATA_ANALYSIS,
      complexity:           COMPLEXITY.COMPLEX,
      confidence:           0.80,
      requiresTools:        true,
      requiresConfirmation: false,
    };
  }
  if (WORKFLOW_PATTERNS.some(p => p.test(message))) {
    return {
      intent:               INTENTS.WORKFLOW_TASK,
      complexity:           COMPLEXITY.COMPLEX,
      confidence:           0.75,
      requiresTools:        true,
      requiresConfirmation: true,
    };
  }
  return null;
}

// ── LLM-based classification ───────────────────────────────────────────
async function llmClassify(message, context) {
  const groq = new GroqDirectProvider({ timeout: 10000 });

  const systemPrompt = `You are an intent classifier for EduNexus, an institutional management platform.
Classify the user message and return ONLY valid JSON with these fields:
{
  "intent": one of [GENERAL_CHAT, EDUNEXUS_QUESTION, DATA_QUERY, DATA_ANALYSIS, FORM_TASK, AUTOFILL_TASK, ANALYTICS_TASK, MODULE_TASK, DOCUMENT_TASK, FILE_TASK, WORKFLOW_TASK, ACCOUNT_TASK, NOTIFICATION_TASK, UNKNOWN],
  "complexity": one of [SIMPLE, MODERATE, COMPLEX, CRITICAL],
  "confidence": number between 0 and 1,
  "requiresTools": boolean,
  "requiresConfirmation": boolean
}
ACCOUNT_TASK and CRITICAL complexity is ONLY for password changes or credential modifications.
Respond ONLY with the JSON object. No explanation.`;

  const result = await groq.generateStructured({
    messages: [{ role: "user", content: message }],
    system:   systemPrompt,
  });

  const data = result.data;

  // Validate the response
  if (!INTENTS[data?.intent]) data.intent = INTENTS.GENERAL_CHAT;
  if (!COMPLEXITY[data?.complexity]) data.complexity = COMPLEXITY.MODERATE;
  if (typeof data?.confidence !== "number") data.confidence = 0.7;

  return {
    intent:               data.intent,
    complexity:           data.complexity,
    confidence:           Math.min(Math.max(data.confidence, 0), 1),
    requiresTools:        !!data.requiresTools,
    requiresConfirmation: !!data.requiresConfirmation,
  };
}

function defaultResult(intent, complexity) {
  return {
    intent,
    complexity,
    confidence:           0.5,
    requiresTools:        false,
    requiresConfirmation: false,
  };
}

module.exports = { IntentClassifier, INTENTS, COMPLEXITY };
