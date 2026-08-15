/**
 * agent/planner/PlanExecutor.js — Step-by-Step Execution Orchestrator
 *
 * Step 3: Executes a validated ExecutionPlan step-by-step.
 *
 * Design rules:
 *   - Respects dependency ordering (topological sort)
 *   - Checks tool/agent/capability/risk on EACH step before executing
 *   - LLM plan output is NEVER authorization
 *   - BLOCKED steps propagate to dependent steps
 *   - requires_confirmation stops execution → WAITING_FOR_CONFIRMATION
 *   - Bounded retry for retryable errors only
 *   - Emits structured events for observability
 *   - At Step 3: most steps with tools are BLOCKED (tools not yet registered)
 *                This is expected and correct — plan is still created/validated
 */

"use strict";

const { PLAN_STATUS, STEP_STATUS, idempotencyKey } = require("./ExecutionPlan");
const { CAPABILITIES, CAPABILITY_USER_REQUIREMENT } = require("../registry/AgentCapabilities");
const { globalRegistry: toolRegistry }              = require("../registry/ToolRegistry");
const { globalAgentRegistry }                       = require("../registry/AgentRegistry");
const { AgentErrors }                               = require("../errors/AgentErrors");
const { AGENT_EVENTS }                              = require("../runtime/AgentEvent");
const logger                                        = require("../../utils/logger");

const MAX_RETRIES = () => parseInt(process.env.AGENT_MAX_RETRIES,       10) || 2;
const MAX_STEPS   = () => parseInt(process.env.AGENT_MAX_PLAN_STEPS,    10) || 15;

// ── Non-retryable error codes ─────────────────────────────────────────────
const NON_RETRYABLE_CODES = new Set([
  "PERMISSION_DENIED",
  "AUTHENTICATION_REQUIRED",
  "TOOL_NOT_FOUND",
  "AGENT_NOT_FOUND",
  "CAPABILITY_BLOCKED",
  "RISK_BLOCKED",
  "CONFIRMATION_REQUIRED",
  "INVALID_INPUT",
]);

class PlanExecutor {
  /**
   * Execute a validated ExecutionPlan step-by-step.
   *
   * @param {ExecutionPlan} plan       — Validated plan
   * @param {object}        context    — AgentContext (enriched)
   * @param {object}        [emitter]  — AgentEventEmitter
   * @returns {Promise<ExecutorResult>}
   */
  static async execute(plan, context, emitter) {
    const emit = (type, payload) => emitter?.emit(type, payload);
    const outputs = new Map(); // stepId → output data
    let blockedCount = 0;

    plan.transitionTo(PLAN_STATUS.RUNNING);
    emit(AGENT_EVENTS.PLAN_CREATED, {
      planId:     plan.planId,
      goal:       plan.goal,
      complexity: plan.complexity,
      steps:      plan.steps.length,
    });

    // ── Resolve execution order (topological sort) ────────────────────────
    const executionOrder = topologicalSort(plan.steps);

    let stepCount = 0;

    for (const step of executionOrder) {
      stepCount++;
      if (stepCount > MAX_STEPS()) {
        plan.transitionIfValid(PLAN_STATUS.BLOCKED);
        return buildResult(plan, outputs, blockedCount, "MAX_STEPS_EXCEEDED");
      }

      // ── Check if any dependency has failed/blocked ─────────────────────
      const blockingDep = findBlockingDependency(step, plan, outputs);
      if (blockingDep) {
        step.transitionIfValid(STEP_STATUS.BLOCKED);
        step.error = `Blocked by dependency: ${blockingDep}`;
        blockedCount++;

        emit(AGENT_EVENTS.STEP_BLOCKED, {
          planId:   plan.planId,
          stepId:   step.stepId,
          reason:   `Dependency "${blockingDep}" failed or was blocked`,
        });
        logger.warn("[PlanExecutor] Step blocked by dependency", {
          stepId:     step.stepId,
          blockingDep,
        });
        continue;
      }

      // ── Mark READY ─────────────────────────────────────────────────────
      step.transitionIfValid(STEP_STATUS.READY);
      emit(AGENT_EVENTS.STEP_READY, {
        planId:  plan.planId,
        stepId:  step.stepId,
        type:    step.type,
      });

      // ── Confirmation gate ──────────────────────────────────────────────
      if (step.requiresConfirmation || plan.requiresConfirmation) {
        step.transitionIfValid(STEP_STATUS.WAITING);
        plan.transitionIfValid(PLAN_STATUS.WAITING);

        emit(AGENT_EVENTS.WAITING_FOR_CONFIRMATION, {
          planId: plan.planId,
          stepId: step.stepId,
          reason: "This action requires explicit user confirmation before execution",
        });

        return buildResult(plan, outputs, blockedCount, "WAITING_FOR_CONFIRMATION");
      }

      // ── Execute step ───────────────────────────────────────────────────
      const execResult = await executeStep(step, plan, context, outputs, emit);

      if (execResult.blocked) {
        blockedCount++;
        continue;
      }

      if (execResult.failed) {
        // Check if dependents should propagate failure
        propagateFailure(step, plan, emit);
        continue;
      }

      // Store output reference
      if (execResult.output !== undefined) {
        outputs.set(step.stepId, execResult.output);
      }
    }

    // ── Determine final plan status ───────────────────────────────────────
    const allFailed  = plan.steps.every(s => s.isTerminal && s.isBlocking);
    const hasBlocked = blockedCount > 0;

    if (allFailed) {
      plan.transitionIfValid(PLAN_STATUS.FAILED);
      emit(AGENT_EVENTS.PLAN_FAILED, { planId: plan.planId });
    } else {
      plan.complete();
      emit(AGENT_EVENTS.PLAN_COMPLETED, {
        planId:       plan.planId,
        stepsRun:     stepCount,
        blockedCount,
      });
    }

    return buildResult(plan, outputs, blockedCount, null);
  }
}

// ── Execute a single step ─────────────────────────────────────────────────

async function executeStep(step, plan, context, outputs, emit) {
  step.transitionIfValid(STEP_STATUS.RUNNING);
  step.startedAt = new Date().toISOString();
  step.attempts++;

  emit(AGENT_EVENTS.STEP_STARTED, {
    planId:    plan.planId,
    stepId:    step.stepId,
    type:      step.type,
    agentName: step.agentName,
    toolName:  step.toolName,
    ikey:      idempotencyKey(plan.planId, step.stepId, step.attempts),
  });

  logger.info("[PlanExecutor] Step started", {
    planId:  plan.planId,
    stepId:  step.stepId,
    type:    step.type,
    tool:    step.toolName,
    attempt: step.attempts,
  });

  // ── Capability gate ────────────────────────────────────────────────────
  const capBlock = checkCapabilities(step, context);
  if (capBlock) {
    step.transitionIfValid(STEP_STATUS.BLOCKED);
    step.error = capBlock;
    emit(AGENT_EVENTS.STEP_BLOCKED, { planId: plan.planId, stepId: step.stepId, reason: capBlock });
    return { blocked: true };
  }

  // ── Agent existence gate ────────────────────────────────────────────────
  if (step.agentName && step.agentName !== "supervisor") {
    const agentDef = globalAgentRegistry.get(step.agentName);
    if (!agentDef) {
      const reason = `Agent "${step.agentName}" is not registered in AgentRegistry`;
      step.transitionIfValid(STEP_STATUS.BLOCKED);
      step.error = reason;
      emit(AGENT_EVENTS.STEP_BLOCKED, { planId: plan.planId, stepId: step.stepId, reason });
      return { blocked: true };
    }
  }

  // ── Tool gate ──────────────────────────────────────────────────────────
  if (step.toolName) {
    if (!toolRegistry.has(step.toolName)) {
      const reason = `Tool "${step.toolName}" is not registered — operation not yet available`;
      step.transitionIfValid(STEP_STATUS.BLOCKED);
      step.error = reason;
      emit(AGENT_EVENTS.STEP_BLOCKED, { planId: plan.planId, stepId: step.stepId, reason });
      logger.info("[PlanExecutor] Step BLOCKED: tool unavailable", {
        planId:   plan.planId,
        stepId:   step.stepId,
        toolName: step.toolName,
      });
      return { blocked: true };
    }

    // ── Risk gate ──────────────────────────────────────────────────────
    const resolver = context._permissionResolver;
    if (resolver) {
      try {
        const tool = toolRegistry.get(step.toolName);
        if (!resolver.canExecuteAtRisk(tool.riskLevel)) {
          const reason = `Risk level "${tool.riskLevel}" not allowed for role "${resolver.role}"`;
          step.transitionIfValid(STEP_STATUS.BLOCKED);
          step.error = reason;
          emit(AGENT_EVENTS.STEP_BLOCKED, { planId: plan.planId, stepId: step.stepId, reason });
          return { blocked: true };
        }
      } catch {
        // Tool lookup failed — already handled above
      }
    }

    // ── Actually execute the tool (with retry) ─────────────────────────
    return await executeToolWithRetry(step, plan, context, outputs, emit);
  }

  // ── No tool: mark completed (planning step, reasoning step, etc.) ──────
  step.transitionIfValid(STEP_STATUS.COMPLETED);
  step.finishedAt = new Date().toISOString();

  emit(AGENT_EVENTS.STEP_COMPLETED, {
    planId: plan.planId,
    stepId: step.stepId,
    type:   step.type,
  });

  return { output: { type: "planning_step", stepId: step.stepId } };
}

// ── Tool Execution with Retry ─────────────────────────────────────────────

async function executeToolWithRetry(step, plan, context, outputs, emit) {
  const maxRetries = step.retryable ? Math.min(step.maxRetries, MAX_RETRIES()) : 0;
  const resolver   = context._permissionResolver;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const tool   = toolRegistry.get(step.toolName);
      const args   = resolveInputRef(step.inputRef, outputs);

      emit(AGENT_EVENTS.TOOL_REQUESTED, {
        planId:   plan.planId,
        stepId:   step.stepId,
        toolName: step.toolName,
        attempt,
      });

      const result = await toolRegistry.execute(
        step.toolName, args, context, resolver, null
      );

      step.transitionIfValid(STEP_STATUS.COMPLETED);
      step.finishedAt = new Date().toISOString();
      step.output = result;

      emit(AGENT_EVENTS.TOOL_COMPLETED, {
        planId:   plan.planId,
        stepId:   step.stepId,
        toolName: step.toolName,
      });

      emit(AGENT_EVENTS.STEP_COMPLETED, {
        planId: plan.planId,
        stepId: step.stepId,
      });

      return { output: result };

    } catch (err) {
      const code = err.code || "UNKNOWN";

      // Non-retryable errors: fail immediately
      if (NON_RETRYABLE_CODES.has(code) || !step.retryable || attempt >= maxRetries) {
        step.transitionIfValid(STEP_STATUS.FAILED);
        step.error      = err.message;
        step.finishedAt = new Date().toISOString();

        emit(AGENT_EVENTS.TOOL_FAILED, {
          planId:   plan.planId,
          stepId:   step.stepId,
          toolName: step.toolName,
          code,
          retryable: false,
        });

        emit(AGENT_EVENTS.STEP_FAILED, {
          planId: plan.planId,
          stepId: step.stepId,
          reason: err.message,
        });

        logger.error("[PlanExecutor] Step failed", {
          planId:   plan.planId,
          stepId:   step.stepId,
          toolName: step.toolName,
          error:    err.message,
          code,
        });

        return { failed: true };
      }

      // Retryable: wait and try again
      const delay = (attempt + 1) * 1000;
      logger.warn("[PlanExecutor] Step retry %d/%d", attempt + 1, maxRetries, {
        stepId: step.stepId,
        delay,
      });
      await sleep(delay);
    }
  }

  return { failed: true };
}

// ── Helpers ───────────────────────────────────────────────────────────────

function checkCapabilities(step, context) {
  if (!step.requiredCapabilities?.length) return null;
  for (const cap of step.requiredCapabilities) {
    const userCapField = CAPABILITY_USER_REQUIREMENT[cap];
    if (userCapField && context?.capabilities && !context.capabilities[userCapField]) {
      return `User lacks capability "${cap}" (context.capabilities.${userCapField} is false)`;
    }
  }
  return null;
}

function findBlockingDependency(step, plan, _outputs) {
  for (const depId of (step.dependsOn || [])) {
    const depStep = plan.getStep(depId);
    if (depStep && depStep.isBlocking) {
      return depId;
    }
  }
  return null;
}

function propagateFailure(failedStep, plan, emit) {
  for (const step of plan.steps) {
    if (step.dependsOn?.includes(failedStep.stepId) &&
        [STEP_STATUS.PENDING, STEP_STATUS.READY].includes(step.status)) {
      step.transitionIfValid(STEP_STATUS.BLOCKED);
      step.error = `Dependency "${failedStep.stepId}" failed`;
      emit(AGENT_EVENTS.STEP_BLOCKED, {
        planId: plan.planId,
        stepId: step.stepId,
        reason: step.error,
      });
    }
  }
}

function resolveInputRef(inputRef, outputs) {
  if (!inputRef) return {};
  // Parse "task-output://step_1" → look up step_1 output
  const match = String(inputRef).match(/^task-output:\/\/(.+)$/);
  if (match) {
    return outputs.get(match[1]) || {};
  }
  return {};
}

function topologicalSort(steps) {
  // Kahn's BFS for execution ordering (same algorithm as PlanValidator)
  const inDegree   = new Map(steps.map(s => [s.stepId, 0]));
  const successors = new Map(steps.map(s => [s.stepId, []]));
  const stepMap    = new Map(steps.map(s => [s.stepId, s]));

  for (const step of steps) {
    for (const dep of (step.dependsOn || [])) {
      inDegree.set(step.stepId, (inDegree.get(step.stepId) || 0) + 1);
      if (successors.has(dep)) {
        successors.get(dep).push(step.stepId);
      }
    }
  }

  const queue  = steps.filter(s => (inDegree.get(s.stepId) || 0) === 0);
  const result = [];

  while (queue.length > 0) {
    const node = queue.shift();
    result.push(node);
    for (const succId of (successors.get(node.stepId) || [])) {
      const newDeg = (inDegree.get(succId) || 0) - 1;
      inDegree.set(succId, newDeg);
      if (newDeg === 0) queue.push(stepMap.get(succId));
    }
  }

  return result;
}

function buildResult(plan, outputs, blockedCount, stopReason) {
  return {
    plan,
    outputs: Object.fromEntries(outputs),
    blockedCount,
    stopReason,
    completedCount: plan.steps.filter(s => s.status === STEP_STATUS.COMPLETED).length,
    failedCount:    plan.steps.filter(s => s.status === STEP_STATUS.FAILED).length,
  };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { PlanExecutor };
