/**
 * agent/registry/AgentRegistry.js — Agent Registration Mechanism
 *
 * Manages the registration and lookup of specialized agents.
 *
 * Step 1: Registry mechanism only. No specialized agents are registered yet.
 *
 * Future specialized agents:
 *   DataAgent, FormAgent, AutofillAgent, ExcelAgent,
 *   DocumentAgent, AnalyticsAgent, WorkflowAgent, etc.
 *
 * Agent contract:
 * {
 *   name:        string       — Unique agent identifier
 *   description: string       — Agent responsibility
 *   intents:     string[]     — INTENTS values this agent handles
 *   permissions: string[]     — Required permissions
 *   run:         async (context, task, tools) => AgentResult
 * }
 */

"use strict";

const { AgentErrors } = require("../errors/AgentErrors");

class AgentRegistry {
  constructor() {
    this._agents = new Map();
  }

  /**
   * Register a specialized agent.
   * @param {object} agentDef
   */
  register(agentDef) {
    if (!agentDef.name) throw new Error("AgentRegistry: agent.name is required");
    if (typeof agentDef.run !== "function") {
      throw new Error(`AgentRegistry: agent "${agentDef.name}" must have a run() function`);
    }

    this._agents.set(agentDef.name, {
      name:        agentDef.name,
      description: agentDef.description || "",
      intents:     agentDef.intents     || [],
      permissions: agentDef.permissions || [],
      run:         agentDef.run,
      registeredAt: new Date().toISOString(),
    });

    return this;
  }

  /**
   * Find the best agent for a given intent.
   * Returns null if no specialized agent matches (use Supervisor default path).
   *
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
   * Get a specific agent by name.
   */
  get(name) {
    return this._agents.get(name) || null;
  }

  /**
   * List all registered agents (for diagnostics).
   */
  list() {
    return Array.from(this._agents.values()).map(a => ({
      name:        a.name,
      description: a.description,
      intents:     a.intents,
      registeredAt: a.registeredAt,
    }));
  }
}

// ── Global agent registry ─────────────────────────────────────────────────
const globalAgentRegistry = new AgentRegistry();

// Step 1: No specialized agents registered yet.
// Future steps will call globalAgentRegistry.register({...}) for each new agent.

module.exports = { AgentRegistry, globalAgentRegistry };
