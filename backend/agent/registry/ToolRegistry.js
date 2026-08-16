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

const { RISK_LEVELS, PERMISSIONS } = require("../permissions/PermissionResolver");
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


// ── Step 4: EduNexus Data Tools ───────────────────────────────────────────
// All tools below are READ-ONLY. They call internal Node endpoints via
// NodeInternalClient with the established x-internal-api-key mechanism.
// The LLM selects tool names from this registry — it cannot invent names.
// Institute scope is always enforced server-side.

const { nodeClient } = require("../tools/NodeInternalClient");
const { ToolAuditLogger } = require("../tools/ToolAuditLogger");

/**
 * Build the user_context payload from AgentContext.
 * SECURITY: institute/user identity always comes from the trusted context,
 * NEVER from LLM-supplied arguments.
 */
function buildUserContext(context) {
  return {
    userId:        context.user?.id        || context.user?.userId || "",
    role:          context.user?.role      || "student",
    instituteName: context.user?.instituteId || context.user?.instituteName || "",
    department:    context.user?.departmentId || context.user?.department || "",
  };
}

// ── user.get_current ──────────────────────────────────────────────────────
globalRegistry.register({
  name:        "user.get_current",
  description: "Returns safe, non-sensitive identity information for the currently authenticated user (name, role, institute, department). Does NOT return passwords, tokens, or credentials.",
  version:     "1.0",
  category:    "IDENTITY",
  permissions: [],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     5000,
  inputSchema:  {},
  outputSchema: {
    user_id: "string", display_name: "string", role: "string",
    institute_id: "string", department: "string",
  },
  execute: async (context, _args) => {
    ToolAuditLogger.executionStarted({ toolName: "user.get_current", userId: context.user?.id });
    const result = await nodeClient.post("/internal/ai/user/current", {
      user_context: buildUserContext(context),
    });
    ToolAuditLogger.executionCompleted({ toolName: "user.get_current", userId: context.user?.id });
    return result.user;
  },
});

// ── faculty.get_current ───────────────────────────────────────────────────
globalRegistry.register({
  name:        "faculty.get_current",
  description: "Returns the faculty profile of the currently authenticated user. Only available when role=faculty.",
  version:     "1.0",
  category:    "FACULTY",
  permissions: [PERMISSIONS.FACULTY_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     5000,
  inputSchema:  {},
  outputSchema: {
    user_id: "string", display_name: "string", department: "string", institute_id: "string",
  },
  execute: async (context, _args) => {
    ToolAuditLogger.executionStarted({ toolName: "faculty.get_current", userId: context.user?.id });
    const result = await nodeClient.post("/internal/ai/user/current", {
      user_context: buildUserContext(context),
    });
    ToolAuditLogger.executionCompleted({ toolName: "faculty.get_current", userId: context.user?.id });
    // Return faculty-framed view of current user
    return {
      faculty_id:    result?.user?.user_id,
      name:          result?.user?.display_name,
      department:    result?.user?.department,
      institute_id:  result?.user?.institute_id,
      role:          result?.user?.role,
    };
  },
});

// ── faculty.search ────────────────────────────────────────────────────────
globalRegistry.register({
  name:        "faculty.search",
  description: "Search faculty members within the current institute. Filters: query (name/email), department. Results are always scoped to the authenticated user's institute.",
  version:     "1.0",
  category:    "FACULTY",
  permissions: [PERMISSIONS.FACULTY_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     8000,
  inputSchema: {
    query:       { type: "string",  optional: true, maxLength: 100 },
    department:  { type: "string",  optional: true, maxLength: 100 },
    page:        { type: "integer", optional: true, min: 1 },
    page_size:   { type: "integer", optional: true, min: 1, max: 50 },
  },
  outputSchema: {
    results: "array", total: "number", page: "number", page_size: "number", has_more: "boolean",
  },
  execute: async (context, args) => {
    ToolAuditLogger.executionStarted({ toolName: "faculty.search", userId: context.user?.id });
    // Input sanitization: only pass whitelisted fields
    const input = {};
    if (typeof args.query      === "string") input.query      = args.query.substring(0, 100);
    if (typeof args.department === "string") input.department = args.department.substring(0, 100);
    if (typeof args.page      === "number")  input.page      = Math.max(1, Math.floor(args.page));
    if (typeof args.page_size === "number")  input.page_size = Math.min(50, Math.max(1, Math.floor(args.page_size)));

    const result = await nodeClient.post("/internal/ai/faculty/search", {
      user_context: buildUserContext(context),
      input,
    });
    ToolAuditLogger.executionCompleted({ toolName: "faculty.search", userId: context.user?.id });
    return result;
  },
});

// ── module.list ───────────────────────────────────────────────────────────
globalRegistry.register({
  name:        "module.list",
  description: "Lists modules visible to the current user according to role-based visibility rules. Returns module metadata (no full field definitions). Filters: status.",
  version:     "1.0",
  category:    "MODULE",
  permissions: [PERMISSIONS.MODULE_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     8000,
  inputSchema: {
    status:    { type: "string",  optional: true },
    page:      { type: "integer", optional: true, min: 1 },
    page_size: { type: "integer", optional: true, min: 1, max: 50 },
  },
  outputSchema: {
    results: "array", total: "number", page: "number", has_more: "boolean",
  },
  execute: async (context, args) => {
    ToolAuditLogger.executionStarted({ toolName: "module.list", userId: context.user?.id });
    const input = {};
    if (typeof args.status    === "string") input.status    = args.status.trim().substring(0, 30);
    if (typeof args.page      === "number") input.page      = Math.max(1, Math.floor(args.page));
    if (typeof args.page_size === "number") input.page_size = Math.min(50, Math.max(1, Math.floor(args.page_size)));

    const result = await nodeClient.post("/internal/ai/module/list", {
      user_context: buildUserContext(context),
      input,
    });
    ToolAuditLogger.executionCompleted({ toolName: "module.list", userId: context.user?.id });
    return result;
  },
});

// ── module.get ────────────────────────────────────────────────────────────
globalRegistry.register({
  name:        "module.get",
  description: "Returns a single module with its full field definitions (field names, labels, types, required status, validation rules). Used when the AI needs to know form fields. Scope is always enforced.",
  version:     "1.0",
  category:    "MODULE",
  permissions: [PERMISSIONS.MODULE_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     8000,
  inputSchema: {
    module_id: { type: "string", required: true, maxLength: 100 },
  },
  outputSchema: {
    module: "object|null",
  },
  execute: async (context, args) => {
    ToolAuditLogger.executionStarted({ toolName: "module.get", userId: context.user?.id });
    if (!args.module_id || typeof args.module_id !== "string") {
      throw Object.assign(new Error("module.get requires module_id"), { code: "INVALID_INPUT" });
    }
    const result = await nodeClient.post("/internal/ai/module/get", {
      user_context: buildUserContext(context),
      input: { module_id: String(args.module_id).trim().substring(0, 100) },
    });
    ToolAuditLogger.executionCompleted({ toolName: "module.get", userId: context.user?.id });
    return result;
  },
});

// ── submission.list ───────────────────────────────────────────────────────
globalRegistry.register({
  name:        "submission.list",
  description: "Lists module submissions/assignments scoped to the authorized user. Faculty see their own; admins can filter by faculty_id. Filters: module_id, status, faculty_id (admin only).",
  version:     "1.0",
  category:    "SUBMISSION",
  permissions: [PERMISSIONS.SUBMISSION_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     10000,
  inputSchema: {
    module_id:  { type: "string",  optional: true, maxLength: 100 },
    status:     { type: "string",  optional: true },
    faculty_id: { type: "string",  optional: true, maxLength: 100 },
    page:       { type: "integer", optional: true, min: 1 },
    page_size:  { type: "integer", optional: true, min: 1, max: 50 },
  },
  outputSchema: {
    results: "array", total: "number", page: "number", has_more: "boolean",
  },
  execute: async (context, args) => {
    ToolAuditLogger.executionStarted({ toolName: "submission.list", userId: context.user?.id });
    const input = {};
    if (typeof args.module_id  === "string") input.module_id  = args.module_id.trim().substring(0, 100);
    if (typeof args.status     === "string") input.status     = args.status.trim().substring(0, 30);
    if (typeof args.faculty_id === "string") input.faculty_id = args.faculty_id.trim().substring(0, 100);
    if (typeof args.page       === "number") input.page       = Math.max(1, Math.floor(args.page));
    if (typeof args.page_size  === "number") input.page_size  = Math.min(50, Math.max(1, Math.floor(args.page_size)));

    const result = await nodeClient.post("/internal/ai/submission/list", {
      user_context: buildUserContext(context),
      input,
    });
    ToolAuditLogger.executionCompleted({ toolName: "submission.list", userId: context.user?.id });
    return result;
  },
});

// ── submission.status ─────────────────────────────────────────────────────
globalRegistry.register({
  name:        "submission.status",
  description: "Returns a compact completion summary: total, submitted, in_progress, pending, incomplete, completion_percentage. Scoped to authorized user. Optional filter: module_id.",
  version:     "1.0",
  category:    "SUBMISSION",
  permissions: [PERMISSIONS.SUBMISSION_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     8000,
  inputSchema: {
    module_id:  { type: "string", optional: true, maxLength: 100 },
    faculty_id: { type: "string", optional: true, maxLength: 100 },
  },
  outputSchema: {
    status: {
      total: "number", submitted: "number", in_progress: "number",
      pending: "number", incomplete: "number", completion_percentage: "number",
    },
  },
  execute: async (context, args) => {
    ToolAuditLogger.executionStarted({ toolName: "submission.status", userId: context.user?.id });
    const input = {};
    if (typeof args.module_id  === "string") input.module_id  = args.module_id.trim().substring(0, 100);
    if (typeof args.faculty_id === "string") input.faculty_id = args.faculty_id.trim().substring(0, 100);

    const result = await nodeClient.post("/internal/ai/submission/status", {
      user_context: buildUserContext(context),
      input,
    });
    ToolAuditLogger.executionCompleted({ toolName: "submission.status", userId: context.user?.id });
    return result;
  },
});

// ── academic_year.get_current ─────────────────────────────────────────────
globalRegistry.register({
  name:        "academic_year.get_current",
  description: "Returns the current academic year and year type (semester/annual) for the user's institute from the real InstitutionConfig. Does not hard-code any year value.",
  version:     "1.0",
  category:    "ACADEMIC",
  permissions: [PERMISSIONS.MODULE_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     5000,
  inputSchema:  {},
  outputSchema: {
    academic_year: { current_year: "string|null", year_type: "string|null" },
  },
  execute: async (context, _args) => {
    ToolAuditLogger.executionStarted({ toolName: "academic_year.get_current", userId: context.user?.id });
    const result = await nodeClient.post("/internal/ai/academic-year/current", {
      user_context: buildUserContext(context),
    });
    ToolAuditLogger.executionCompleted({ toolName: "academic_year.get_current", userId: context.user?.id });
    return result.academic_year;
  },
});

// ── institute.get_current ─────────────────────────────────────────────────
globalRegistry.register({
  name:        "institute.get_current",
  description: "Returns safe information about the current user's institute: name, academic year, program types, accreditation frameworks. Never exposes internal config or API keys.",
  version:     "1.0",
  category:    "INSTITUTE",
  permissions: [PERMISSIONS.MODULE_READ],
  riskLevel:   RISK_LEVELS.READ,
  readOnly:    true,
  timeout:     5000,
  inputSchema:  {},
  outputSchema: {
    institute: {
      institute_id: "string", display_name: "string", academic_year: "string|null",
    },
  },
  execute: async (context, _args) => {
    ToolAuditLogger.executionStarted({ toolName: "institute.get_current", userId: context.user?.id });
    const result = await nodeClient.post("/internal/ai/institute/current", {
      user_context: buildUserContext(context),
    });
    ToolAuditLogger.executionCompleted({ toolName: "institute.get_current", userId: context.user?.id });
    return result.institute;
  },
});

module.exports = { ToolRegistry, globalRegistry };

