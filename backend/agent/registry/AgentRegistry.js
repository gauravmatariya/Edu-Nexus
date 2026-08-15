/**
 * agent/registry/AgentRegistry.js — Agent Registration Mechanism
 *
 * Step 3 updates:
 *   - Agents now declare: version, capabilities[], riskLevel, supportedTaskTypes[]
 *   - register() validates capability declarations against AgentCapabilities
 *   - SupervisorAgent and PlannerAgent registered at startup
 *   - findForCapability() added for Step 3 plan execution routing
 *
 * Agent contract:
 * {
 *   name:               string       — Unique agent identifier
 *   description:        string       — Agent responsibility
 *   version:            string       — Semver
 *   capabilities:       string[]     — CAPABILITIES values this agent provides
 *   riskLevel:          string       — PLAN_RISK value
 *   supportedTaskTypes: string[]     — Plan step types this agent handles
 *   intents:            string[]     — INTENTS values (for findForIntent)
 *   run:                async (context, task, tools) => AgentResult
 * }
 */

"use strict";

const { AgentErrors }                = require("../errors/AgentErrors");
const { CAPABILITIES }               = require("./AgentCapabilities");

const ALL_CAPABILITIES = new Set(Object.values(CAPABILITIES));

class AgentRegistry {
  constructor() {
    this._agents = new Map();
  }

  /**
   * Register an agent.
   * @param {object} agentDef — See contract above
   */
  register(agentDef) {
    if (!agentDef.name) throw new Error("AgentRegistry: agent.name is required");
    if (typeof agentDef.run !== "function") {
      throw new Error(`AgentRegistry: agent "${agentDef.name}" must have a run() function`);
    }

    // Validate capability declarations
    const validatedCaps = (agentDef.capabilities || []).filter(cap => {
      if (!ALL_CAPABILITIES.has(cap)) {
        console.warn(`[AgentRegistry] Unknown capability "${cap}" on agent "${agentDef.name}" — ignored`);
        return false;
      }
      return true;
    });

    this._agents.set(agentDef.name, {
      name:               agentDef.name,
      description:        agentDef.description        || "",
      version:            agentDef.version             || "1.0.0",
      capabilities:       validatedCaps,
      riskLevel:          agentDef.riskLevel           || "LOW",
      supportedTaskTypes: agentDef.supportedTaskTypes  || [],
      intents:            agentDef.intents             || [],
      run:                agentDef.run,
      registeredAt:       new Date().toISOString(),
    });

    return this; // Chainable
  }

  /**
   * Find the best agent for a given intent.
   * Returns null if no specialized agent matches (Supervisor handles it).
   * @param {string} intent — INTENTS value
   * @returns {object|null}
   */
  findForIntent(intent) {
    for (const agent of this._agents.values()) {
      if (agent.intents.includes(intent)) return agent;
    }
    return null;
  }

  /**
   * Find an agent that provides a specific capability.
   * Used by PlanExecutor to resolve step.agentName from capabilities.
   * @param {string} capability — CAPABILITIES value
   * @returns {object|null}
   */
  findForCapability(capability) {
    for (const agent of this._agents.values()) {
      if (agent.capabilities.includes(capability)) return agent;
    }
    return null;
  }

  /**
   * Get a specific agent by name. Returns null if not found (safe).
   */
  get(name) {
    return this._agents.get(name) || null;
  }

  /**
   * Check if an agent exists.
   */
  has(name) {
    return this._agents.has(name);
  }

  /**
   * List all registered agents (for diagnostics / planner prompt).
   */
  list() {
    return Array.from(this._agents.values()).map(a => ({
      name:               a.name,
      description:        a.description,
      version:            a.version,
      capabilities:       a.capabilities,
      riskLevel:          a.riskLevel,
      supportedTaskTypes: a.supportedTaskTypes,
      intents:            a.intents,
      registeredAt:       a.registeredAt,
    }));
  }
}

// ── Global agent registry ─────────────────────────────────────────────────
const globalAgentRegistry = new AgentRegistry();

// ── Step 3: Register built-in agents at startup ───────────────────────────
// Load agent definitions (lazy require to avoid circular deps at module load)
try {
  const { SupervisorAgentDefinition } = require("../agents/SupervisorAgent");
  const { PlannerAgentDefinition }    = require("../agents/PlannerAgentDef");

  globalAgentRegistry.register(SupervisorAgentDefinition);
  globalAgentRegistry.register(PlannerAgentDefinition);
} catch (err) {
  console.warn("[AgentRegistry] Could not auto-register built-in agents:", err.message);
}

// ── Future specialized agents registered in later Steps ───────────────────
// Step 4: globalAgentRegistry.register(DataAgentDefinition);
// Step 5: globalAgentRegistry.register(FormAgentDefinition);
// Step 6: globalAgentRegistry.register(FileAgentDefinition);

module.exports = { AgentRegistry, globalAgentRegistry };
