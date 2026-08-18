/**
 * agent/tasks/BackgroundClassifier.js — Deterministic INTERACTIVE vs BACKGROUND classifier.
 *
 * Step 11: Background Task Classification.
 *
 * RULE: The decision is based on DETERMINISTIC signals, NOT LLM judgment.
 * The LLM cannot force a task into BACKGROUND mode to bypass interactive safeguards.
 *
 * Thresholds are configurable via env vars (AGENT_BG_THRESHOLD_*).
 * A user CAN explicitly request BACKGROUND mode, which is always respected.
 */

"use strict";

const { env } = require("../../config/env");
const logger  = require("../../utils/logger");

// ── Classifier result type ────────────────────────────────────────────────
// { mode: 'INTERACTIVE'|'BACKGROUND', priority: 'LOW'|'NORMAL'|'HIGH', signals: string[] }

// ── Explicit keywords that request background execution ───────────────────
const BG_KEYWORDS = [
  "in background",
  "background task",
  "run in background",
  "continue in background",
  "run async",
  "queue it",
  "schedule",
  "when free",
  "when you can",
  "overnight",
  "later",
];

class BackgroundClassifier {
  /**
   * Classify a task as INTERACTIVE or BACKGROUND.
   *
   * @param {object} intentResult — output from IntentClassifier
   * @param {object} context      — AgentContext (enriched)
   * @returns {{ mode: string, priority: string, signals: string[], batchSize: number }}
   */
  static classify(intentResult, context) {
    const signals     = [];
    let   isBackground = false;

    const prompt       = (context?.task?.userPrompt || "").toLowerCase();
    const complexity   = intentResult?.complexity   || "SIMPLE";
    const estRecords   = intentResult?.estimatedRecords   || 0;
    const estFiles     = intentResult?.estimatedFiles     || 0;
    const estSteps     = intentResult?.estimatedSteps     || (intentResult?.requiresTools ? 5 : 2);
    const estToolCalls = intentResult?.estimatedToolCalls || 0;
    const artifactCount= intentResult?.artifactCount      || 0;

    const BG_RECORDS   = env.AGENT_BG_THRESHOLD_RECORDS || 50;
    const BG_STEPS     = env.AGENT_BG_THRESHOLD_STEPS   || 8;

    // ── Signal 1: explicit user request ────────────────────────────────────
    if (BG_KEYWORDS.some(kw => prompt.includes(kw))) {
      signals.push("USER_EXPLICIT_BACKGROUND_REQUEST");
      isBackground = true;
    }

    // ── Signal 2: large record count ───────────────────────────────────────
    if (estRecords >= BG_RECORDS) {
      signals.push(`LARGE_RECORD_COUNT(${estRecords})`);
      isBackground = true;
    }

    // ── Signal 3: many files ───────────────────────────────────────────────
    if (estFiles > 5) {
      signals.push(`MANY_FILES(${estFiles})`);
      isBackground = true;
    }

    // ── Signal 4: many plan steps ──────────────────────────────────────────
    if (estSteps >= BG_STEPS) {
      signals.push(`MANY_PLAN_STEPS(${estSteps})`);
      isBackground = true;
    }

    // ── Signal 5: many tool calls ──────────────────────────────────────────
    if (estToolCalls > 10) {
      signals.push(`MANY_TOOL_CALLS(${estToolCalls})`);
      isBackground = true;
    }

    // ── Signal 6: multiple artifact generation ─────────────────────────────
    if (artifactCount > 3) {
      signals.push(`MULTI_ARTIFACT(${artifactCount})`);
      isBackground = true;
    }

    // ── Signal 7: CRITICAL complexity always background ───────────────────
    if (complexity === "CRITICAL") {
      signals.push("CRITICAL_COMPLEXITY");
      isBackground = true;
    }

    // ── Derive priority (server-managed; user cannot set to bypass limits) ─
    const priority = _derivePriority(complexity, isBackground, signals);

    // ── Derive suggested batch size ────────────────────────────────────────
    const batchSize = _deriveBatchSize(estRecords);

    const mode = isBackground ? "BACKGROUND" : "INTERACTIVE";

    logger.info("[BackgroundClassifier]", { mode, priority, signals });
    return { mode, priority, signals, batchSize };
  }
}

function _derivePriority(complexity, isBackground, signals) {
  // Background large tasks are LOW to protect quota
  if (isBackground && signals.includes("CRITICAL_COMPLEXITY")) return "HIGH";
  if (isBackground) return "LOW";
  if (complexity === "COMPLEX" || complexity === "CRITICAL") return "NORMAL";
  return "NORMAL";
}

function _deriveBatchSize(estRecords) {
  if (estRecords >= 500) return 50;
  if (estRecords >= 100) return 25;
  if (estRecords >= 50)  return 10;
  return env.AGENT_TASK_BATCH_SIZE || 50;
}

module.exports = { BackgroundClassifier };
