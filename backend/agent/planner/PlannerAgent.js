/**
 * agent/planner/PlannerAgent.js — LLM-Based Structured Plan Generator
 *
 * Step 3: Calls the configured LLM to produce a structured ExecutionPlan JSON.
 *
 * Design rules:
 *   - LLM output is NEVER trusted as authorization
 *   - Structured JSON output validated by schema before building ExecutionPlan
 *   - One retry on malformed JSON (bounded)
 *   - Provider config comes from env (AI_PLANNER_MODEL → AI_PRIMARY_MODEL fallback)
 *   - Context passed to LLM: user role, page, module, conversation summary,
 *     available agent names, available tool names
 *   - NEVER passed: passwords, raw permissions, MongoDB IDs, API keys
 */

"use strict";

const { ExecutionPlan, PlanStep, PLAN_RISK } = require("./ExecutionPlan");
const { CAPABILITIES }                        = require("../registry/AgentCapabilities");
const { ProviderRouter }                      = require("../providers/ProviderRouter");
const { globalAgentRegistry }                 = require("../registry/AgentRegistry");
const { globalRegistry: toolRegistry }        = require("../registry/ToolRegistry");
const { AgentErrors }                         = require("../errors/AgentErrors");
const { COMPLEXITY }                          = require("../intent/IntentClassifier");
const logger                                  = require("../../utils/logger");

// ── Valid plan step types ─────────────────────────────────────────────────
const VALID_STEP_TYPES = new Set([
  "context_analysis", "data_retrieval", "data_analysis",
  "form_inspection",  "field_mapping",  "validation",
  "generate_output",  "verify_output",  "clarification_request",
  "user_confirmation","respond",        "workflow_step",
]);

class PlannerAgent {
  /**
   * Generate a structured ExecutionPlan for the given context.
   *
   * @param {object} context      — AgentContext (enriched, Step 2)
   * @param {object} intentResult — { intent, complexity, requiresTools, requiresConfirmation }
   * @param {object} [emitter]    — AgentEventEmitter
   * @returns {Promise<ExecutionPlan>}
   */
  static async plan(context, intentResult, emitter) {
    const prompt = buildPlannerPrompt(context, intentResult);

    // Try once, then retry once on malformed JSON
    let rawPlan = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await ProviderRouter.generateStructured(
          {
            messages: [{ role: "user", content: prompt.userMessage }],
            system:   prompt.systemPrompt,
          },
          { emitter }
        );

        rawPlan = result.data;
        if (rawPlan && typeof rawPlan === "object") break;

        logger.warn("[PlannerAgent] Attempt %d: invalid JSON structure, retrying", attempt);
      } catch (err) {
        if (attempt === 2) {
          logger.error("[PlannerAgent] Both planning attempts failed", { error: err.message });
          throw AgentErrors.wrap(err);
        }
        logger.warn("[PlannerAgent] Attempt %d failed: %s, retrying", attempt, err.message);
      }
    }

    if (!rawPlan) {
      throw AgentErrors.internal("PlannerAgent: could not generate a valid plan after 2 attempts");
    }

    return buildExecutionPlan(rawPlan, context, intentResult);
  }
}

// ── Build Tool Catalog for LLM Prompt ────────────────────────────────────

function buildToolCatalog(registry) {
  try {
    const tools = registry.list();
    if (!tools.length) return "  (none registered yet)";
    return tools.map(t =>
      `  - ${t.name}: ${t.description ? t.description.substring(0, 100) : ""}${t.riskLevel ? ` [${t.riskLevel.toUpperCase()}]` : ""}`
    ).join("\n");
  } catch {
    return "  (tool catalog unavailable)";
  }
}

// ── Build Planner Prompt ──────────────────────────────────────────────────

function buildPlannerPrompt(context, intentResult) {
  // Safe context summary for LLM (no secrets)
  const userRole    = context.user?.role       || "unknown";
  const institute   = context.user?.instituteId || "unknown";
  const department  = context.user?.departmentId || null;
  const page        = context.location?.page    || "unknown";
  const moduleId    = context.location?.moduleId || null;
  const formId      = context.location?.formId  || null;
  const year        = context.location?.academicYear || null;
  const userName    = context.user?.displayName || context.user?.name || null;
  const convSummary = context.conversation?.summary || null;

  // Available registered agents (ONLY names that actually exist)
  const availableAgents = globalAgentRegistry.list().map(a => a.name);
  // Available registered tools (ONLY names that actually exist)
  const availableTools  = toolRegistry.list().map(t => t.name);

  const systemPrompt = `You are a task planner for EduNexus, an institutional data management platform.

Your role is to create a minimal, actionable execution plan for the given user request.

STRICT RULES:
1. Return ONLY valid JSON matching the schema below. No markdown, no explanation outside JSON.
2. Do NOT invent tools. Only reference tools from: [${availableTools.join(", ")}]
3. Do NOT invent agents. Only reference agents from: [${availableAgents.join(", ")}]
4. Do NOT assign permissions to yourself or the user.
5. Do NOT plan dangerous operations (password changes, record deletion, mass updates).
6. If a required tool is unavailable, include the step but set tool_name to null.
7. Keep plans minimal — 2-8 steps maximum. Prefer fewer steps.
8. Each step description must be specific (not vague like "process request").
9. dependsOn must reference valid step_id values within the same plan.
10. risk_level: "LOW" for read/analysis, "MEDIUM" for data retrieval, "HIGH" for writes, "CRITICAL" for account actions.

USER CONTEXT (authoritative, from server):
- Role: ${userRole}
- Institute: ${institute}${department ? `\n- Department: ${department}` : ""}${userName ? `\n- Name: ${userName}` : ""}

APPLICATION CONTEXT:
- Current Page: ${page}${moduleId ? `\n- Active Module ID: ${moduleId}` : ""}${formId ? `\n- Active Form ID: ${formId}` : ""}${year ? `\n- Academic Year: ${year}` : ""}
${convSummary ? `\nCONVERSATION CONTEXT:\n${convSummary}` : ""}

AVAILABLE AGENTS: ${availableAgents.length > 0 ? availableAgents.join(", ") : "supervisor"}

AVAILABLE TOOLS (Step 4 — Read-Only):
${buildToolCatalog(toolRegistry)}

TOOL USAGE GUIDANCE:
- user.get_current: Use to confirm who the user is
- faculty.get_current: Use when user is asking about their own faculty profile
- faculty.search: Use to find faculty by name or department
- module.list: Use to show available modules to the user
- module.get: Use when you need the specific fields of a module (for form inspection)
- submission.list: Use to retrieve the user's actual submission records
- submission.status: Use FIRST for completion/count questions (faster, returns summary only)
- academic_year.get_current: Use when academic year context is needed
- institute.get_current: Use for institute-level information

IMPORTANT: submission.status is preferred over submission.list for count/summary questions.
IMPORTANT: If user asks "show incomplete submissions", use submission.list with status filter.
IMPORTANT: If user asks "how many incomplete", use submission.status.

VALID STEP TYPES: context_analysis, data_retrieval, data_analysis, form_inspection, field_mapping, validation, generate_output, verify_output, clarification_request, user_confirmation, respond, workflow_step

RETURN this exact JSON schema:
{
  "goal": "string (max 200 chars)",
  "risk_level": "LOW|MEDIUM|HIGH|CRITICAL",
  "requires_confirmation": false,
  "estimated_tool_calls": 0,
  "rationale": "string (1 sentence, why this plan was chosen)",
  "steps": [
    {
      "step_id": "step_1",
      "type": "context_analysis",
      "description": "Specific description of what this step does",
      "agent_name": "supervisor",
      "depends_on": [],
      "parallelizable": false,
      "required_capabilities": [],
      "risk_level": "LOW",
      "tool_name": null,
      "retryable": false,
      "max_retries": 0,
      "requires_confirmation": false
    }
  ]
}`;

  const userMessage = `Intent: ${intentResult.intent}
Complexity: ${intentResult.complexity}
Requires Tools: ${intentResult.requiresTools}

User Request: "${(context.task?.userPrompt || "").slice(0, 500)}"

Create a minimal execution plan for this request.`;

  return { systemPrompt, userMessage };
}

// ── Build ExecutionPlan from raw LLM JSON ─────────────────────────────────

function buildExecutionPlan(raw, context, intentResult) {
  // Sanitize steps array
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];

  const steps = rawSteps
    .filter(s => s && typeof s === "object")
    .slice(0, parseInt(process.env.AGENT_MAX_PLAN_STEPS, 10) || 15)
    .map((s, idx) => {
      const stepId = sanitizeString(s.step_id) || `step_${idx + 1}`;

      return new PlanStep({
        stepId,
        type:                 sanitizeStepType(s.type),
        description:          sanitizeString(s.description, 500),
        agentName:            sanitizeString(s.agent_name, 64) || "supervisor",
        dependsOn:            sanitizeStringArray(s.depends_on),
        parallelizable:       !!s.parallelizable,
        requiredCapabilities: sanitizeStringArray(s.required_capabilities)
          .filter(c => c in CAPABILITIES),
        riskLevel:            sanitizeRisk(s.risk_level),
        toolName:             sanitizeString(s.tool_name, 128) || null,
        retryable:            !!s.retryable,
        maxRetries:           Math.min(parseInt(s.max_retries, 10) || 0, 3),
        requiresConfirmation: !!s.requires_confirmation,
      });
    });

  const plan = new ExecutionPlan({
    goal:                 sanitizeString(raw.goal, 300) || `Process ${intentResult.intent} request`,
    complexity:           intentResult.complexity,
    riskLevel:            sanitizeRisk(raw.risk_level),
    steps,
    requiresConfirmation: !!raw.requires_confirmation || (intentResult.complexity === COMPLEXITY.CRITICAL),
    estimatedToolCalls:   Math.min(parseInt(raw.estimated_tool_calls, 10) || 0, 20),
  });

  // Store rationale internally (never exposed to client)
  plan._rationale = sanitizeString(raw.rationale, 300) || null;

  logger.info("[PlannerAgent] Plan built", {
    planId:    plan.planId,
    goal:      plan.goal,
    steps:     plan.steps.length,
    complexity:plan.complexity,
    riskLevel: plan.riskLevel,
    requiresConfirmation: plan.requiresConfirmation,
  });

  return plan;
}

// ── Sanitization Helpers ──────────────────────────────────────────────────

function sanitizeString(val, maxLen = 200) {
  if (!val || typeof val !== "string") return null;
  return val.trim().replace(/[\x00-\x1F\x7F]/g, "").slice(0, maxLen);
}

function sanitizeStringArray(val) {
  if (!Array.isArray(val)) return [];
  return val.filter(v => typeof v === "string").map(v => sanitizeString(v, 128)).filter(Boolean);
}

function sanitizeStepType(val) {
  const s = sanitizeString(val, 64);
  if (s && VALID_STEP_TYPES.has(s)) return s;
  return "respond"; // Default to safe fallback
}

function sanitizeRisk(val) {
  const s = String(val || "").toUpperCase();
  return PLAN_RISK[s] || PLAN_RISK.LOW;
}

module.exports = { PlannerAgent };
