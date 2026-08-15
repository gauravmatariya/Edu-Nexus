/**
 * agent/planner/ExecutionPlan.js — Structured Execution Plan Model
 *
 * Step 3: Full plan + step model with state machines.
 *
 * Design rules:
 *   - Plans are CREATED by PlannerAgent, VALIDATED by PlanValidator,
 *     EXECUTED by PlanExecutor
 *   - State machine prevents impossible transitions
 *   - idempotencyKey() prevents accidental duplicate execution
 *   - toClientSafe() / toSummary() never expose internal state
 */

"use strict";

const { randomUUID } = require("crypto");

// ── Plan Status State Machine ─────────────────────────────────────────────
const PLAN_STATUS = Object.freeze({
  CREATED:                 "CREATED",
  VALIDATING:              "VALIDATING",
  READY:                   "READY",
  RUNNING:                 "RUNNING",
  WAITING:                 "WAITING",
  COMPLETED:               "COMPLETED",
  FAILED:                  "FAILED",
  CANCELLED:               "CANCELLED",
  BLOCKED:                 "BLOCKED",
});

// Valid plan transitions
const PLAN_TRANSITIONS = Object.freeze({
  [PLAN_STATUS.CREATED]:    [PLAN_STATUS.VALIDATING, PLAN_STATUS.FAILED, PLAN_STATUS.CANCELLED],
  [PLAN_STATUS.VALIDATING]: [PLAN_STATUS.READY, PLAN_STATUS.FAILED, PLAN_STATUS.CANCELLED],
  [PLAN_STATUS.READY]:      [PLAN_STATUS.RUNNING, PLAN_STATUS.CANCELLED],
  [PLAN_STATUS.RUNNING]:    [PLAN_STATUS.WAITING, PLAN_STATUS.COMPLETED, PLAN_STATUS.FAILED, PLAN_STATUS.BLOCKED],
  [PLAN_STATUS.WAITING]:    [PLAN_STATUS.RUNNING, PLAN_STATUS.CANCELLED],
  [PLAN_STATUS.COMPLETED]:  [], // Terminal
  [PLAN_STATUS.FAILED]:     [], // Terminal
  [PLAN_STATUS.CANCELLED]:  [], // Terminal
  [PLAN_STATUS.BLOCKED]:    [PLAN_STATUS.RUNNING, PLAN_STATUS.CANCELLED],
});

// ── Step Status State Machine ─────────────────────────────────────────────
const STEP_STATUS = Object.freeze({
  PENDING:   "PENDING",
  READY:     "READY",
  RUNNING:   "RUNNING",
  WAITING:   "WAITING",
  COMPLETED: "COMPLETED",
  FAILED:    "FAILED",
  SKIPPED:   "SKIPPED",
  BLOCKED:   "BLOCKED",
  CANCELLED: "CANCELLED",
});

// Valid step transitions
const STEP_TRANSITIONS = Object.freeze({
  [STEP_STATUS.PENDING]:   [STEP_STATUS.READY,     STEP_STATUS.SKIPPED,  STEP_STATUS.BLOCKED, STEP_STATUS.CANCELLED],
  [STEP_STATUS.READY]:     [STEP_STATUS.RUNNING,   STEP_STATUS.SKIPPED,  STEP_STATUS.BLOCKED, STEP_STATUS.CANCELLED],
  [STEP_STATUS.RUNNING]:   [STEP_STATUS.WAITING,   STEP_STATUS.COMPLETED,STEP_STATUS.FAILED,  STEP_STATUS.BLOCKED],
  [STEP_STATUS.WAITING]:   [STEP_STATUS.RUNNING,   STEP_STATUS.CANCELLED],
  [STEP_STATUS.COMPLETED]: [], // Terminal
  [STEP_STATUS.FAILED]:    [], // Terminal
  [STEP_STATUS.SKIPPED]:   [], // Terminal
  [STEP_STATUS.BLOCKED]:   [], // Terminal
  [STEP_STATUS.CANCELLED]: [], // Terminal
});

// ── Risk Levels (aligned with PermissionResolver.RISK_LEVELS) ─────────────
const PLAN_RISK = Object.freeze({
  LOW:      "LOW",
  MEDIUM:   "MEDIUM",
  HIGH:     "HIGH",
  CRITICAL: "CRITICAL",
});

// ── PlanStep ──────────────────────────────────────────────────────────────
class PlanStep {
  /**
   * @param {object} data
   * @param {string}   data.stepId
   * @param {string}   data.type              — e.g. "context_analysis", "data_retrieval"
   * @param {string}   data.description       — Human-readable description
   * @param {string}   data.agentName         — Registered agent name
   * @param {string[]} [data.dependsOn]       — stepIds this step depends on
   * @param {boolean}  [data.parallelizable]  — Can run concurrently with siblings
   * @param {string[]} [data.requiredCapabilities]
   * @param {string}   [data.riskLevel]       — PLAN_RISK value
   * @param {string}   [data.toolName]        — ToolRegistry tool name (if tool call)
   * @param {string}   [data.inputRef]        — "task-output://stepId" reference
   * @param {string}   [data.outputRef]       — "task-output://stepId" reference
   * @param {boolean}  [data.retryable]
   * @param {number}   [data.maxRetries]
   * @param {boolean}  [data.requiresConfirmation]
   */
  constructor(data) {
    this.stepId               = data.stepId || randomUUID();
    this.type                 = String(data.type || "unknown").toLowerCase().slice(0, 64);
    this.description          = String(data.description || "").slice(0, 500);
    this.agentName            = String(data.agentName || "supervisor");
    this.dependsOn            = Array.isArray(data.dependsOn) ? [...data.dependsOn] : [];
    this.parallelizable       = !!data.parallelizable;
    this.requiredCapabilities = Array.isArray(data.requiredCapabilities) ? [...data.requiredCapabilities] : [];
    this.riskLevel            = PLAN_RISK[data.riskLevel] || PLAN_RISK.LOW;
    this.toolName             = data.toolName || null;
    this.inputRef             = data.inputRef  || null;
    this.outputRef            = data.outputRef || null;
    this.retryable            = !!data.retryable;
    this.maxRetries           = Math.min(data.maxRetries ?? 0, 3);
    this.requiresConfirmation = !!data.requiresConfirmation;

    // Runtime state (mutable)
    this.status     = STEP_STATUS.PENDING;
    this.attempts   = 0;
    this.output     = null;  // Result stored here after execution
    this.error      = null;  // Error details if FAILED
    this.startedAt  = null;
    this.finishedAt = null;
  }

  // ── Step State Machine ─────────────────────────────────────────────────

  transitionTo(newStatus) {
    const allowed = STEP_TRANSITIONS[this.status];
    if (!allowed || !allowed.includes(newStatus)) {
      throw new Error(
        `Invalid step transition: ${this.stepId} ${this.status} → ${newStatus}`
      );
    }
    this.status = newStatus;
    if (newStatus === STEP_STATUS.RUNNING) this.startedAt = new Date().toISOString();
    if ([STEP_STATUS.COMPLETED, STEP_STATUS.FAILED, STEP_STATUS.BLOCKED,
         STEP_STATUS.SKIPPED, STEP_STATUS.CANCELLED].includes(newStatus)) {
      this.finishedAt = new Date().toISOString();
    }
  }

  transitionIfValid(newStatus) {
    const allowed = STEP_TRANSITIONS[this.status];
    if (allowed && allowed.includes(newStatus)) {
      this.transitionTo(newStatus);
      return true;
    }
    return false;
  }

  get isTerminal() {
    return [STEP_STATUS.COMPLETED, STEP_STATUS.FAILED, STEP_STATUS.SKIPPED,
            STEP_STATUS.BLOCKED, STEP_STATUS.CANCELLED].includes(this.status);
  }

  get isBlocking() {
    // A failed/blocked step blocks its dependents
    return [STEP_STATUS.FAILED, STEP_STATUS.BLOCKED, STEP_STATUS.CANCELLED].includes(this.status);
  }

  toClientSafe() {
    return {
      stepId:      this.stepId,
      type:        this.type,
      description: this.description,
      status:      this.status,
      agentName:   this.agentName,
      riskLevel:   this.riskLevel,
      parallelizable: this.parallelizable,
      requiresConfirmation: this.requiresConfirmation,
    };
  }
}

// ── ExecutionPlan ─────────────────────────────────────────────────────────
class ExecutionPlan {
  /**
   * @param {object}     data
   * @param {string}     data.goal
   * @param {string}     data.complexity         — COMPLEXITY value
   * @param {string}     [data.riskLevel]        — PLAN_RISK value
   * @param {PlanStep[]} data.steps
   * @param {boolean}    [data.requiresConfirmation]
   * @param {number}     [data.estimatedToolCalls]
   * @param {string}     [data.rationale]        — Brief rationale (NOT stored on client)
   */
  constructor(data) {
    this.planId               = data.planId || randomUUID();
    this.goal                 = String(data.goal || "Process request").slice(0, 300);
    this.complexity           = data.complexity || "MODERATE";
    this.riskLevel            = PLAN_RISK[data.riskLevel] || PLAN_RISK.LOW;
    this.steps                = (data.steps || []).map(s =>
      s instanceof PlanStep ? s : new PlanStep(s)
    );
    this.requiresConfirmation = !!data.requiresConfirmation;
    this.estimatedToolCalls   = Math.min(data.estimatedToolCalls ?? 0, 20);
    this.maxSteps             = parseInt(process.env.AGENT_MAX_PLAN_STEPS, 10) || 15;
    this.createdAt            = new Date().toISOString();
    this._status              = PLAN_STATUS.CREATED;
    this._rationale           = null; // Never serialized to client
  }

  // ── Plan State Machine ─────────────────────────────────────────────────

  get status() { return this._status; }

  transitionTo(newStatus) {
    const allowed = PLAN_TRANSITIONS[this._status];
    if (!allowed || !allowed.includes(newStatus)) {
      throw new Error(
        `Invalid plan transition: ${this.planId} ${this._status} → ${newStatus}`
      );
    }
    this._status = newStatus;
  }

  transitionIfValid(newStatus) {
    const allowed = PLAN_TRANSITIONS[this._status];
    if (allowed && allowed.includes(newStatus)) {
      this.transitionTo(newStatus);
      return true;
    }
    return false;
  }

  // ── Step Helpers ───────────────────────────────────────────────────────

  getStep(stepId) {
    return this.steps.find(s => s.stepId === stepId) || null;
  }

  /**
   * Mark all PENDING steps as SKIPPED (used when plan completes early or is cancelled).
   */
  skipPending() {
    for (const step of this.steps) {
      if (step.status === STEP_STATUS.PENDING || step.status === STEP_STATUS.READY) {
        step.transitionIfValid(STEP_STATUS.SKIPPED);
      }
    }
  }

  complete() {
    this.skipPending();
    this.transitionIfValid(PLAN_STATUS.COMPLETED);
    this.completedAt = new Date().toISOString();
  }

  // ── Summary / Serialization ────────────────────────────────────────────

  toSummary() {
    const completed = this.steps.filter(s => s.status === STEP_STATUS.COMPLETED).length;
    const blocked   = this.steps.filter(s => s.status === STEP_STATUS.BLOCKED).length;
    return (
      `Plan[${this.planId.slice(0, 8)}]: ${this.goal} ` +
      `(${this.steps.length} steps, ${completed} completed, ${blocked} blocked, ` +
      `complexity: ${this.complexity})`
    );
  }

  /**
   * Client-safe representation — never includes rationale or raw outputs.
   */
  toClientSafe() {
    return {
      planId:     this.planId,
      goal:       this.goal,
      complexity: this.complexity,
      riskLevel:  this.riskLevel,
      status:     this._status,
      requiresConfirmation: this.requiresConfirmation,
      steps: this.steps.map(s => s.toClientSafe()),
    };
  }
}

// ── Idempotency Key Utility ───────────────────────────────────────────────
/**
 * Generate a stable idempotency key for a step execution attempt.
 * Prevents accidental duplicate execution of write operations.
 */
function idempotencyKey(planId, stepId, attempt = 1) {
  return `${planId}::${stepId}::attempt${attempt}`;
}

module.exports = {
  ExecutionPlan,
  PlanStep,
  PLAN_STATUS,
  STEP_STATUS,
  PLAN_RISK,
  PLAN_TRANSITIONS,
  STEP_TRANSITIONS,
  idempotencyKey,
};
