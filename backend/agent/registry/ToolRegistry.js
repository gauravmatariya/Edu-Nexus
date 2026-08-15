/**
 * agent/registry/ToolRegistry.js — Tool Registry Foundation
 *
 * Manages the registration and lookup of agent tools.
 *
 * Step 1: Registry mechanism + ONE safe read-only foundation tool.
 * Future steps will register powerful tools (data access, form operations, etc.)
 *
 * Tool contract:
 * {
 *   name:        string   — Unique tool identifier
 *   description: string   — What this tool does
 *   version:     string   — Semver
 *   permissions: string[] — Required PERMISSIONS values
 *   riskLevel:   string   — RISK_LEVELS value
 *   timeout:     number   — ms
 *   inputSchema: object   — Expected input shape
 *   outputSchema:object   — Expected output shape
 *   execute:     async (context, args) => {}
 * }
 */

"use strict";

const { RISK_LEVELS } = require("../permissions/PermissionResolver");
const { AgentErrors } = require("../errors/AgentErrors");

class ToolRegistry {
  constructor() {
    this._tools = new Map();
  }

  /**
   * Register a tool.
   * @param {object} toolDef — See tool contract above
   */
  register(toolDef) {
    if (!toolDef.name || typeof toolDef.name !== "string") {
      throw new Error("ToolRegistry: tool.name is required");
    }
    if (typeof toolDef.execute !== "function") {
      throw new Error(`ToolRegistry: tool "${toolDef.name}" must have an execute() function`);
    }

    this._tools.set(toolDef.name, {
      name:        toolDef.name,
      description: toolDef.description || "",
      version:     toolDef.version     || "1.0",
      permissions: toolDef.permissions || [],
      riskLevel:   toolDef.riskLevel   || RISK_LEVELS.READ,
      timeout:     toolDef.timeout     || 10000,
      inputSchema: toolDef.inputSchema || {},
      outputSchema:toolDef.outputSchema|| {},
      execute:     toolDef.execute,
      registeredAt: new Date().toISOString(),
    });

    return this; // Chainable
  }

  /**
   * Retrieve a tool by name.
   * @throws {AgentError} if tool not found
   */
  get(name) {
    const tool = this._tools.get(name);
    if (!tool) {
      throw AgentErrors.toolNotFound(name);
    }
    return tool;
  }

  /**
   * Check if a tool exists.
   */
  has(name) {
    return this._tools.has(name);
  }

  /**
   * Execute a tool with permission checking.
   *
   * @param {string} toolName
   * @param {object} args            — Tool input arguments
   * @param {AgentContext} context   — Full agent context (for permission check)
   * @param {PermissionResolver} resolver — Server-side permission resolver
   * @param {AgentSession} session   — For limit enforcement
   * @returns {Promise<object>}
   */
  async execute(toolName, args, context, resolver, session) {
    const tool = this.get(toolName); // Throws if not found

    // ── Permission check ─────────────────────────────────────────────────
    for (const perm of tool.permissions) {
      resolver.require(perm);  // Throws AgentError.permissionDenied if missing
    }

    // ── Risk level check ─────────────────────────────────────────────────
    if (!resolver.canExecuteAtRisk(tool.riskLevel)) {
      throw AgentErrors.permissionDenied(
        `Tool "${toolName}" risk level "${tool.riskLevel}" not allowed for role "${resolver.role}"`
      );
    }

    // ── Enforce tool call limit ──────────────────────────────────────────
    if (session) session.incrementToolCall();

    // ── Execute with timeout ─────────────────────────────────────────────
    const timeoutMs = tool.timeout || 10000;

    try {
      const result = await Promise.race([
        tool.execute(context, args),
        new Promise((_, reject) =>
          setTimeout(() =>
            reject(AgentErrors.timeout(`Tool "${toolName}" timed out after ${timeoutMs}ms`)),
            timeoutMs
          )
        ),
      ]);
      return result;
    } catch (err) {
      if (err.isAgentError) throw err;
      throw AgentErrors.create(
        AgentErrors.codes.TOOL_EXECUTION_FAILED,
        `Tool "${toolName}" failed: ${err.message}`,
        { tool: toolName }
      );
    }
  }

  /**
   * List all registered tools (safe for diagnostics).
   */
  list() {
    return Array.from(this._tools.values()).map(t => ({
      name:        t.name,
      description: t.description,
      version:     t.version,
      riskLevel:   t.riskLevel,
      permissions: t.permissions,
    }));
  }
}

// ── Global registry instance ──────────────────────────────────────────────
const globalRegistry = new ToolRegistry();

// ── Foundation Tool: get_current_user_context ────────────────────────────
// The one safe read-only tool available in Step 1.
// Returns only what the current user is authorized to see about themselves.
globalRegistry.register({
  name:        "get_current_user_context",
  description: "Returns the current authenticated user's safe context (identity, role, location, permissions).",
  version:     "1.0",
  permissions: [], // No special permissions needed — returns own context
  riskLevel:   RISK_LEVELS.READ,
  timeout:     2000,
  inputSchema:  {},
  outputSchema: {
    userId:      "string",
    role:        "string",
    page:        "string|null",
    capabilities:"object",
  },
  execute: async (context, _args) => {
    // Return ONLY safe, non-sensitive identity information
    return {
      userId:      context.user.id,
      role:        context.user.role,
      instituteId: context.user.instituteId,
      department:  context.user.departmentId,
      page:        context.location?.page,
      route:       context.location?.route,
      moduleId:    context.location?.moduleId,
      capabilities: {
        canReadData:      context.capabilities.canReadData,
        canWriteData:     context.capabilities.canWriteData,
        canGenerateFiles: context.capabilities.canGenerateFiles,
        canViewAnalytics: context.capabilities.canViewAnalytics,
      },
      // NEVER return: password, tokens, API keys, permissions array raw
    };
  },
});

module.exports = { ToolRegistry, globalRegistry };
