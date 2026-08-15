/**
 * agent/planner/TaskPlanner.js — Structured Task Planner
 *
 * Creates a plan object for the current task.
 *
 * Step 1: The planner creates the plan structure and lifecycle.
 *         It does NOT yet execute autonomous multi-step plans
 *         (that requires tools from future steps).
 *
 * Future steps will:
 *   - Connect real tools to plan steps
 *   - Enable autonomous multi-step execution
 *   - Add human-in-the-loop confirmation for destructive steps
 */

"use strict";

const { randomUUID } = require("crypto");
const { INTENTS, COMPLEXITY } = require("../intent/IntentClassifier");

// ── Plan Step Types ───────────────────────────────────────────────────────
const STEP_TYPES = Object.freeze({
  UNDERSTAND:      "understand",
  CLASSIFY:        "classify",
  RETRIEVE_DATA:   "retrieve_data",
  VALIDATE_DATA:   "validate_data",
  GENERATE_OUTPUT: "generate_output",
  VERIFY_OUTPUT:   "verify_output",
  CONFIRM_USER:    "confirm_user",
  EXECUTE_ACTION:  "execute_action",
  RESPOND:         "respond",
});

// ── Plan Step Status ──────────────────────────────────────────────────────
const STEP_STATUS = Object.freeze({
  PENDING:    "pending",
  RUNNING:    "running",
  COMPLETED:  "completed",
  FAILED:     "failed",
  SKIPPED:    "skipped",
});

// ── TaskPlanner ───────────────────────────────────────────────────────────
class TaskPlanner {
  /**
   * Create a plan for the given intent and context.
   *
   * @param {object} intentResult — { intent, complexity, requiresTools, requiresConfirmation }
   * @param {object} context      — AgentContext
   * @returns {Plan}
   */
  static createPlan(intentResult, context) {
    const { intent, complexity, requiresTools, requiresConfirmation } = intentResult;

    const planId = randomUUID();
    const steps  = buildSteps(intent, complexity, requiresTools, requiresConfirmation);

    return {
      planId,
      goal:        describePlanGoal(intent, context.task.userPrompt),
      intent,
      complexity,
      requiresTools,
      requiresConfirmation,
      steps,
      createdAt:   new Date().toISOString(),
      status:      "pending",

      // Internal: track which step is current
      _currentStep: 0,

      /**
       * Advance a step's status.
       * @param {string} stepId
       * @param {string} status — STEP_STATUS value
       */
      updateStep(stepId, status, result = null) {
        const step = this.steps.find(s => s.id === stepId);
        if (step) {
          step.status    = status;
          step.updatedAt = new Date().toISOString();
          if (result) step.result = result;
        }
      },

      /**
       * Mark the whole plan as complete.
       */
      complete() {
        this.status      = "completed";
        this.completedAt = new Date().toISOString();
        this.steps.forEach(s => {
          if (s.status === STEP_STATUS.PENDING) s.status = STEP_STATUS.SKIPPED;
        });
      },

      /**
       * Safe summary string for logging/client response.
       * NEVER expose chain-of-thought or internal tool call details.
       */
      toSummary() {
        return `Plan: ${this.goal} (${this.steps.length} steps, complexity: ${complexity})`;
      },

      /**
       * Client-safe plan representation.
       * Future: frontend can render plan progress UI from this.
       */
      toClientSafe() {
        return {
          goal:       this.goal,
          complexity: this.complexity,
          steps:      this.steps.map(s => ({
            id:     s.id,
            type:   s.type,
            label:  s.label,
            status: s.status,
          })),
        };
      },
    };
  }

  /**
   * Check if a plan requires human confirmation before execution.
   */
  static requiresConfirmation(plan) {
    return plan.requiresConfirmation === true;
  }

  /**
   * Check if a plan is a simple GENERAL_CHAT that can skip the planner entirely.
   * This is the fast path optimization for "hello" → fast answer.
   */
  static isSimpleDirect(intentResult) {
    return (
      intentResult.complexity === COMPLEXITY.SIMPLE &&
      !intentResult.requiresTools
    );
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function buildSteps(intent, complexity, requiresTools, requiresConfirmation) {
  const steps = [];

  // Every plan starts with understanding
  steps.push(makeStep(STEP_TYPES.UNDERSTAND, "Understanding your request"));

  if (complexity === COMPLEXITY.SIMPLE) {
    steps.push(makeStep(STEP_TYPES.RESPOND, "Generating response"));
    return steps;
  }

  // Moderate and above: classification
  steps.push(makeStep(STEP_TYPES.CLASSIFY, "Analysing request type"));

  // Tool-requiring plans: retrieve data
  if (requiresTools) {
    switch (intent) {
      case INTENTS.DATA_QUERY:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA,   "Searching for relevant records"));
        steps.push(makeStep(STEP_TYPES.VALIDATE_DATA,   "Validating results"));
        break;
      case INTENTS.FORM_TASK:
      case INTENTS.AUTOFILL_TASK:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA,   "Retrieving form and data"));
        steps.push(makeStep(STEP_TYPES.VALIDATE_DATA,   "Validating data completeness"));
        steps.push(makeStep(STEP_TYPES.GENERATE_OUTPUT, "Preparing autofill data"));
        steps.push(makeStep(STEP_TYPES.VERIFY_OUTPUT,   "Verifying output quality"));
        break;
      case INTENTS.MODULE_TASK:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA,   "Checking module configuration"));
        steps.push(makeStep(STEP_TYPES.VALIDATE_DATA,   "Validating module requirements"));
        break;
      case INTENTS.ANALYTICS_TASK:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA,   "Gathering analytics data"));
        steps.push(makeStep(STEP_TYPES.GENERATE_OUTPUT, "Computing analytics"));
        break;
      case INTENTS.WORKFLOW_TASK:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA,   "Loading workflow context"));
        steps.push(makeStep(STEP_TYPES.VALIDATE_DATA,   "Validating workflow prerequisites"));
        steps.push(makeStep(STEP_TYPES.EXECUTE_ACTION,  "Executing workflow steps"));
        break;
      default:
        steps.push(makeStep(STEP_TYPES.RETRIEVE_DATA, "Gathering relevant information"));
    }
  }

  // Confirmation step for sensitive plans
  if (requiresConfirmation) {
    steps.push(makeStep(STEP_TYPES.CONFIRM_USER, "Waiting for your approval"));
  }

  steps.push(makeStep(STEP_TYPES.RESPOND, "Preparing response"));

  return steps;
}

function makeStep(type, label) {
  return {
    id:        randomUUID(),
    type,
    label,
    status:    STEP_STATUS.PENDING,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    result:    null,
  };
}

function describePlanGoal(intent, prompt) {
  const truncated = (prompt || "").slice(0, 100);
  const intentLabels = {
    [INTENTS.GENERAL_CHAT]:     "Respond to conversational message",
    [INTENTS.EDUNEXUS_QUESTION]:"Answer EduNexus platform question",
    [INTENTS.DATA_QUERY]:       "Query institutional data",
    [INTENTS.FORM_TASK]:        "Complete form task",
    [INTENTS.AUTOFILL_TASK]:    "Autofill form data",
    [INTENTS.ANALYTICS_TASK]:   "Generate analytics report",
    [INTENTS.MODULE_TASK]:      "Manage module",
    [INTENTS.WORKFLOW_TASK]:    "Execute workflow",
    [INTENTS.ACCOUNT_TASK]:     "Process account action",
    [INTENTS.UNKNOWN]:          "Handle unknown request",
  };
  return intentLabels[intent] || "Process request";
}

module.exports = { TaskPlanner, STEP_TYPES, STEP_STATUS };
