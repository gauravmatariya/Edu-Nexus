/**
 * agent/planner/PlanValidator.js — Deterministic Plan Validator
 *
 * Step 3: All validation is DETERMINISTIC (zero LLM calls).
 *
 * Validation pipeline:
 *   1. Schema: all required fields present and valid types
 *   2. Duplicate step IDs
 *   3. dependsOn references all exist
 *   4. Circular dependency detection (Kahn's topological sort)
 *   5. Plan length ≤ AGENT_MAX_PLAN_STEPS
 *   6. estimatedToolCalls ≤ AGENT_MAX_TOOL_CALLS
 *   7. All toolName references exist in ToolRegistry
 *   8. All agentName references exist in AgentRegistry
 *   9. Required capabilities match context.capabilities (user must support the step)
 *  10. Description quality check (non-vague)
 *
 * Returns: { valid: boolean, errors: string[], warnings: string[] }
 *
 * SECURITY: If validation fails, the plan MUST NOT execute.
 *           The orchestrator checks valid===true before calling PlanExecutor.
 */

"use strict";

const { STEP_STATUS, PLAN_RISK }                   = require("./ExecutionPlan");
const { globalRegistry: toolRegistry }              = require("../registry/ToolRegistry");
const { globalAgentRegistry }                       = require("../registry/AgentRegistry");
const { CAPABILITY_USER_REQUIREMENT }               = require("../registry/AgentCapabilities");

const MAX_PLAN_STEPS   = () => parseInt(process.env.AGENT_MAX_PLAN_STEPS,  10) || 15;
const MAX_TOOL_CALLS   = () => parseInt(process.env.AGENT_MAX_TOOL_CALLS,  10) || 10;
const MIN_DESCRIPTION  = 5; // Minimum chars for a non-vague description

class PlanValidator {
  /**
   * Validate an ExecutionPlan before execution.
   *
   * @param {ExecutionPlan} plan     — The plan to validate
   * @param {object}        context  — AgentContext (for capability checking)
   * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
   */
  static validate(plan, context) {
    const errors   = [];
    const warnings = [];

    if (!plan || typeof plan !== "object") {
      return { valid: false, errors: ["Plan is null or not an object"], warnings };
    }

    // ── Check 1: Required top-level fields ───────────────────────────────
    if (!plan.planId)    errors.push("plan.planId is required");
    if (!plan.goal)      errors.push("plan.goal is required");
    if (!plan.complexity)errors.push("plan.complexity is required");
    if (!Array.isArray(plan.steps)) {
      errors.push("plan.steps must be an array");
      return { valid: false, errors, warnings }; // Can't proceed without steps
    }

    // ── Check 2: Plan length ──────────────────────────────────────────────
    const maxSteps = MAX_PLAN_STEPS();
    if (plan.steps.length === 0) {
      warnings.push("Plan has zero steps — will use direct response path");
    }
    if (plan.steps.length > maxSteps) {
      errors.push(`Plan has ${plan.steps.length} steps, exceeds maximum of ${maxSteps}`);
    }

    // ── Check 3: Tool call estimate ───────────────────────────────────────
    const maxToolCalls = MAX_TOOL_CALLS();
    if (plan.estimatedToolCalls > maxToolCalls) {
      errors.push(
        `Plan estimatedToolCalls=${plan.estimatedToolCalls} exceeds maximum of ${maxToolCalls}`
      );
    }

    // ── Check 4: Duplicate step IDs ───────────────────────────────────────
    const seenIds = new Set();
    for (const step of plan.steps) {
      if (!step.stepId) {
        errors.push("A step is missing stepId");
        continue;
      }
      if (seenIds.has(step.stepId)) {
        errors.push(`Duplicate step ID: "${step.stepId}"`);
      }
      seenIds.add(step.stepId);
    }

    // ── Check 5: dependsOn references all exist ───────────────────────────
    for (const step of plan.steps) {
      for (const dep of (step.dependsOn || [])) {
        if (!seenIds.has(dep)) {
          errors.push(
            `Step "${step.stepId}" depends on "${dep}" which does not exist in the plan`
          );
        }
      }
    }

    // ── Check 6: Circular dependency detection (Kahn's algorithm) ─────────
    const cycleError = detectCycles(plan.steps);
    if (cycleError) {
      errors.push(cycleError);
    }

    // ── Validate individual steps ─────────────────────────────────────────
    for (const step of plan.steps) {
      validateStep(step, context, errors, warnings);
    }

    return {
      valid:    errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Quick check: is this a plan that can be executed without any tool calls?
   * Used by orchestrator to skip executor for lightweight plans.
   */
  static isDirectAnswerPlan(plan) {
    return plan.steps.length === 0 ||
      plan.steps.every(s => !s.toolName && !s.requiredCapabilities?.length);
  }
}

// ── Per-Step Validation ───────────────────────────────────────────────────

function validateStep(step, context, errors, warnings) {
  const prefix = `Step "${step.stepId || "unknown"}"`;

  // Description quality
  if (!step.description || step.description.trim().length < MIN_DESCRIPTION) {
    errors.push(`${prefix}: description is too vague or missing (min ${MIN_DESCRIPTION} chars)`);
  }

  // Type must be a non-empty string
  if (!step.type || typeof step.type !== "string") {
    errors.push(`${prefix}: type is required and must be a string`);
  }

  // Agent must be registered (if specified)
  if (step.agentName && !globalAgentRegistry.get(step.agentName)) {
    // Warn instead of reject — unregistered agents are BLOCKED at execution time
    warnings.push(`${prefix}: agent "${step.agentName}" is not in the AgentRegistry — step will be BLOCKED`);
  }

  // Tool must exist (if referenced)
  if (step.toolName) {
    if (!toolRegistry.has(step.toolName)) {
      // Step 4: If the tool name looks like a known category (has a dot),
      // it's a registration failure that must be a hard error, not just a warning.
      // e.g. "module.list" spelled wrong, or a hallucinated "database.query"
      const KNOWN_PREFIXES = ["user.", "faculty.", "module.", "submission.", "academic_year.", "institute.", "form.", "student.", "get_current"];
      const looksReal = KNOWN_PREFIXES.some(p => step.toolName.startsWith(p));
      if (looksReal) {
        errors.push(
          `${prefix}: tool "${step.toolName}" is not registered. Valid tools: ${toolRegistry.list().map(t => t.name).join(", ")}`
        );
      } else {
        // Truly unknown name (e.g., "shell.execute", "database.query") — also block
        errors.push(
          `${prefix}: tool "${step.toolName}" is not registered and is not a valid EduNexus tool name`
        );
      }
    }
  }

  // Risk level must be valid
  if (step.riskLevel && !PLAN_RISK[step.riskLevel]) {
    errors.push(`${prefix}: invalid riskLevel "${step.riskLevel}"`);
  }

  // Required capabilities must be known
  for (const cap of (step.requiredCapabilities || [])) {
    if (!(cap in CAPABILITY_USER_REQUIREMENT)) {
      warnings.push(`${prefix}: unknown capability "${cap}" — step may be BLOCKED`);
    }
    // Check the user actually has this capability
    if (context?.capabilities) {
      const userCapField = CAPABILITY_USER_REQUIREMENT[cap];
      if (userCapField && !context.capabilities[userCapField]) {
        warnings.push(
          `${prefix}: user lacks capability "${cap}" (needs context.capabilities.${userCapField}) — step will be BLOCKED`
        );
      }
    }
  }

  // maxRetries bounds check
  if (step.maxRetries > 3) {
    warnings.push(`${prefix}: maxRetries capped at 3 (requested ${step.maxRetries})`);
  }
}

// ── Circular Dependency Detection (Kahn's Topological Sort) ───────────────
/**
 * Returns an error string if a cycle is found, null if the graph is valid.
 *
 * Algorithm:
 *   1. Build adjacency list and in-degree map
 *   2. Queue all steps with in-degree 0
 *   3. BFS: for each node, reduce in-degrees of successors
 *   4. If all nodes visited → no cycle
 *   5. If remaining nodes > 0 → cycle detected
 */
function detectCycles(steps) {
  const inDegree   = new Map();
  const successors = new Map(); // stepId → stepIds that depend on it

  // Initialize
  for (const step of steps) {
    inDegree.set(step.stepId, (step.dependsOn || []).length);
    if (!successors.has(step.stepId)) successors.set(step.stepId, []);
  }

  // Build successor map
  for (const step of steps) {
    for (const dep of (step.dependsOn || [])) {
      if (!successors.has(dep)) successors.set(dep, []);
      successors.get(dep).push(step.stepId);
    }
  }

  // Kahn's BFS
  const queue   = [];
  let visited   = 0;

  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }

  while (queue.length > 0) {
    const node = queue.shift();
    visited++;

    for (const successor of (successors.get(node) || [])) {
      const newDeg = inDegree.get(successor) - 1;
      inDegree.set(successor, newDeg);
      if (newDeg === 0) queue.push(successor);
    }
  }

  if (visited < steps.length) {
    // Find the cycle members for a helpful error message
    const cycleNodes = [...inDegree.entries()]
      .filter(([, deg]) => deg > 0)
      .map(([id]) => id);
    return `Circular dependency detected among steps: [${cycleNodes.join(", ")}]`;
  }

  return null; // No cycle
}

module.exports = { PlanValidator, detectCycles };
