/**
 * agent/agents/PlannerAgentDef.js — Planner Agent Definition
 *
 * Step 3: Formal agent definition registered in AgentRegistry.
 *
 * The PlannerAgent is responsible for:
 *   - Generating structured ExecutionPlans from user requests
 *   - Using the LLM with a structured planner prompt
 *   - Validating LLM output before building ExecutionPlan
 *
 * Actual planning logic is in: agent/planner/PlannerAgent.js
 */

"use strict";

const { CAPABILITIES } = require("../registry/AgentCapabilities");

const PlannerAgentDefinition = Object.freeze({
  name:        "planner",
  description: "Generates structured ExecutionPlans for complex requests. Uses LLM with structured output to decompose tasks into validated steps.",
  version:     "3.0.0",
  capabilities: [
    CAPABILITIES.UNDERSTAND_REQUEST,
    CAPABILITIES.MANAGE_PLAN,
    CAPABILITIES.CLASSIFY_INTENT,
  ],
  riskLevel:          "LOW",
  supportedTaskTypes: [
    "context_analysis",
    "clarification_request",
    "respond",
  ],
  intents: [], // Called by supervisor, not directly by intent

  run: async (_context, _task, _tools) => {
    throw new Error("PlannerAgentDef.run() should not be called directly — use PlannerAgent.plan()");
  },
});

module.exports = { PlannerAgentDefinition };
