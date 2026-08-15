/**
 * agent/agents/SupervisorAgent.js — Supervisor Agent Definition
 *
 * Step 3: Formal agent definition registered in AgentRegistry.
 *
 * The SupervisorAgent handles:
 *   - Understanding and routing requests
 *   - Managing the execution plan lifecycle
 *   - Direct LLM responses for SIMPLE/MODERATE requests
 *   - Delegating COMPLEX/CRITICAL to PlannerAgent + PlanExecutor
 */

"use strict";

const { CAPABILITIES } = require("../registry/AgentCapabilities");

const SupervisorAgentDefinition = Object.freeze({
  name:        "supervisor",
  description: "Orchestrates all agent tasks. Routes requests, manages plans, and handles direct responses for simple queries.",
  version:     "3.0.0",
  capabilities: [
    CAPABILITIES.UNDERSTAND_REQUEST,
    CAPABILITIES.ROUTE_TASKS,
    CAPABILITIES.MANAGE_PLAN,
    CAPABILITIES.CLASSIFY_INTENT,
    CAPABILITIES.DETECT_CONFLICT,
    CAPABILITIES.READ_USER_CONTEXT,
  ],
  riskLevel:          "LOW",
  supportedTaskTypes: ["*"], // Handles all intent types
  intents:            [],    // Not intent-specific (universal)

  /**
   * run() — Entry point called by AgentRegistry.findForIntent().
   * In Step 3, the actual execution happens through AgentOrchestrator
   * which is the runtime entry. This definition is for registry metadata.
   */
  run: async (_context, _task, _tools) => {
    throw new Error("SupervisorAgent.run() should not be called directly — use AgentOrchestrator");
  },
});

module.exports = { SupervisorAgentDefinition };
