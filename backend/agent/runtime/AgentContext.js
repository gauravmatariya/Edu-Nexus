/**
 * agent/runtime/AgentContext.js — Normalized Agent Context Builder
 *
 * Builds ONE canonical context object per agent request from:
 *   1. req.user (set by authenticateToken middleware — AUTHORITATIVE)
 *   2. req.body (user-supplied context hints — NOT authoritative for permissions)
 *
 * SECURITY RULES:
 *   - Permissions are derived server-side from req.user.role + req.user.permissions
 *   - The frontend may send location/page hints but CANNOT inject permissions
 *   - Passwords, tokens, API keys are NEVER stored in this context
 *   - All fields that cannot be determined are null (not invented)
 */

"use strict";

const { randomUUID }  = require("crypto");
const { AgentErrors } = require("../errors/AgentErrors");

// ── Role → Admin scopes mapping ────────────────────────────────────────────
const ADMIN_ROLES = new Set([
  "super_admin",
  "university_admin",
  "institute_admin",
  "admin",
]);

const FACULTY_ROLES = new Set([
  "faculty",
  "admin",
  "institute_admin",
  "university_admin",
  "super_admin",
]);

// ── AgentContext ───────────────────────────────────────────────────────────
class AgentContext {
  constructor(data) {
    // Identity
    this.requestId      = data.requestId;
    this.sessionId      = data.sessionId;
    this.conversationId = data.conversationId;

    // User identity — always from server-side auth, never from client
    this.user = {
      id:           data.user.id,
      mongoId:      data.user.mongoId      || null,
      role:         data.user.role,
      username:     data.user.username,
      name:         data.user.name         || null,  // Enriched by ContextEnricher
      displayName:  data.user.displayName  || data.user.username || null,
      email:        data.user.email        || null,  // Enriched by ContextEnricher
      instituteId:  data.user.instituteId,
      departmentId: data.user.departmentId || null,
      permissions:  data.user.permissions  || [],
      // Never stored: password, tokens, API keys
    };

    // Location context — from frontend hints (for UI awareness only)
    this.location = {
      route:        data.location?.route       || null,
      page:         data.location?.page        || null,
      moduleId:     data.location?.moduleId    || null,
      formId:       data.location?.formId      || null,
      academicYear: data.location?.academicYear || null,
    };

    // Conversation context — loaded from ConversationMemory
    this.conversation = {
      recentMessages: data.conversation?.recentMessages || [],
      summary:        data.conversation?.summary        || null,
    };

    // Task context — from the current request
    this.task = {
      userPrompt: data.task?.userPrompt || "",
      intent:     data.task?.intent     || null,
      status:     data.task?.status     || "CREATED",
    };

    // Capabilities — derived server-side from role (NOT from client input)
    this.capabilities = data.capabilities;

    // Step 2: Context source tracking and confidence
    this.contextSources = data.contextSources || {};
    this.contextStatus  = data.contextStatus  || {};

    // Raw timestamp
    this.createdAt = new Date().toISOString();
  }

  /**
   * Build an AgentContext from an Express request object.
   *
   * @param {object} req — Express request with req.user set by authenticateToken
   * @returns {AgentContext}
   * @throws {AgentError} if req.user is missing
   */
  static fromRequest(req) {
    if (!req.user || !req.user.userId) {
      throw AgentErrors.authRequired("req.user not available — authenticateToken must run first");
    }

    const user = req.user;

    // Generate request-scoped IDs
    const requestId      = randomUUID();
    const conversationId = req.body?.conversationId || req.body?.sessionId || null;
    const sessionId      = user.sessionId || randomUUID();

    // Safe location context from client body (hints only — not trusted for auth)
    const locationHint = req.body?.locationContext || {};
    const location = {
      route:        sanitizeString(locationHint.route)        || null,
      page:         sanitizeString(locationHint.page)         || null,
      moduleId:     sanitizeString(locationHint.moduleId)     || null,
      formId:       sanitizeString(locationHint.formId)       || null,
      academicYear: sanitizeString(locationHint.academicYear) || null,
    };

    // Derive capabilities from server-side role — NEVER from client
    const capabilities = deriveCapabilities(user.role, user.permissions || []);

    return new AgentContext({
      requestId,
      sessionId,
      conversationId,
      user: {
        id:           user.userId,
        role:         user.role,
        username:     user.username   || null,
        instituteId:  user.instituteName || null,
        departmentId: user.department || null,
        permissions:  user.permissions || [],
      },
      location,
      task: {
        userPrompt: sanitizeString(req.body?.message) || "",
      },
      capabilities,
    });
  }

  /**
   * Attach conversation history to this context (after memory is loaded).
   */
  withConversation(recentMessages, summary) {
    this.conversation = {
      recentMessages: Array.isArray(recentMessages)
        ? recentMessages.slice(-getMaxHistory())  // Bounded
        : [],
      summary: summary || null,
    };
    return this;
  }

  /**
   * Set the classified intent on this context.
   */
  withIntent(intent) {
    this.task.intent = intent;
    return this;
  }

  /**
   * Serialize for logging — removes sensitive fields.
   */
  toLogSafe() {
    return {
      requestId:      this.requestId,
      sessionId:      this.sessionId,
      conversationId: this.conversationId,
      userId:         this.user.id,
      role:           this.user.role,
      instituteId:    this.user.instituteId,
      page:           this.location.page,
      route:          this.location.route,
      moduleId:       this.location.moduleId,
      formId:         this.location.formId,
      academicYear:   this.location.academicYear,
      intent:         this.task.intent,
      messageLength:  this.task.userPrompt?.length || 0,
    };
  }

  /**
   * Build a structured system prompt from this context.
   * Delegates to SystemPromptBuilder.
   */
  toSystemPrompt() {
    const { SystemPromptBuilder } = require("../context/SystemPromptBuilder");
    return SystemPromptBuilder.build(this);
  }

  /**
   * Debug-safe representation for diagnostic endpoint.
   * NEVER includes passwords, tokens, full permissions, MongoDB IDs.
   */
  toDebugSafe() {
    return {
      requestId:      this.requestId,
      sessionId:      this.sessionId,
      conversationId: this.conversationId,
      createdAt:      this.createdAt,
      user: {
        id:          this.user.id,
        role:        this.user.role,
        username:    this.user.username,
        displayName: this.user.displayName,
        name:        this.user.name,
        instituteId: this.user.instituteId,
        departmentId:this.user.departmentId,
      },
      location:       { ...this.location },
      contextSources: this.contextSources || {},
      contextStatus:  this.contextStatus  || {},
      task: {
        messageLength: this.task?.userPrompt?.length || 0,
        intent:        this.task?.intent || null,
      },
    };
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Derive capabilities from role and permissions array.
 * This is the ONLY place capabilities are set — never from client input.
 *
 * @param {string}   role
 * @param {string[]} permissions — per-user overrides from User model
 * @returns {object}
 */
function deriveCapabilities(role, permissions) {
  const isAdmin   = ADMIN_ROLES.has(role);
  const isFaculty = FACULTY_ROLES.has(role);
  const isSuper   = role === "super_admin" || role === "university_admin";

  // Base capabilities from role
  const caps = {
    canReadData:         isFaculty || isAdmin,
    canWriteData:        isAdmin,
    canGenerateFiles:    isFaculty || isAdmin,
    canModifyRecords:    isAdmin,
    canManageModules:    isAdmin,
    canManageUsers:      isAdmin,
    canManageCredentials:false,  // Always false at runtime — requires dedicated flow
    canViewAnalytics:    isAdmin,
    canManageInstitute:  isSuper,
  };

  // Apply per-user permission overrides from User.permissions[]
  // These are additive grants, never privilege escalation above super_admin
  for (const perm of permissions) {
    if (perm === "data.read")      caps.canReadData        = true;
    if (perm === "data.write")     caps.canWriteData       = true;
    if (perm === "files.generate") caps.canGenerateFiles   = true;
    if (perm === "records.modify") caps.canModifyRecords   = true;
    if (perm === "modules.manage") caps.canManageModules   = true;
    if (perm === "analytics.view") caps.canViewAnalytics   = true;
  }

  return caps;
}

/**
 * Sanitize a string from client input — strip anything that looks like
 * injection, limit length, return null if invalid.
 */
function sanitizeString(val) {
  if (val === null || val === undefined) return null;
  if (typeof val !== "string") return null;
  // Limit to 500 chars and strip control characters
  return val.replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, "").slice(0, 500) || null;
}

/**
 * Get configurable max history length from env.
 */
function getMaxHistory() {
  const n = parseInt(process.env.AGENT_MAX_HISTORY_MESSAGES, 10);
  return (isNaN(n) || n < 1) ? 20 : Math.min(n, 100);
}

module.exports = { AgentContext };
