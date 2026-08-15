/**
 * agent/context/ContextBuilder.js — Deterministic Agent Context Builder
 *
 * SINGLE source of truth for building the AgentContext from a request.
 * Replaces the previous AgentContext.fromRequest() call in the runtime.
 *
 * Responsibilities:
 *   1. Validate required auth fields (fail fast if missing)
 *   2. Build normalized UserContext from req.user (TRUSTED — JWT-derived)
 *   3. Sanitize and accept ApplicationContext hints from req.body (NOT trusted for auth)
 *   4. Track the source of each field (JWT / frontend / db_cache / default)
 *   5. Assign contextStatus per field (KNOWN / UNKNOWN / AMBIGUOUS)
 *   6. Return an immutable ContextSnapshot
 *
 * SECURITY RULES (enforced here, not just in documentation):
 *   - role:        ALWAYS from req.user.role (JWT). Body.role is SILENTLY IGNORED.
 *   - permissions: ALWAYS from req.user.permissions (JWT). Body.permissions SILENTLY IGNORED.
 *   - userId:      ALWAYS from req.user.userId (JWT).
 *   - instituteId: ALWAYS from req.user.instituteName (JWT).
 *
 * NON-TRUSTED (hints only — sanitized, bounds-checked, never used for auth):
 *   - locationContext.page, route, moduleId, formId, academicYear
 */

"use strict";

const { AgentContext }  = require("../runtime/AgentContext");
const { AgentErrors }   = require("../errors/AgentErrors");
const { randomUUID }    = require("crypto");

// ── Context Status Values ─────────────────────────────────────────────────
const CONTEXT_STATUS = Object.freeze({
  KNOWN:     "KNOWN",      // Field has a confirmed value from a reliable source
  UNKNOWN:   "UNKNOWN",    // Field is null — no value available
  AMBIGUOUS: "AMBIGUOUS",  // Field has a value but conflicts with another signal
});

// ── Context Source Labels ─────────────────────────────────────────────────
const CONTEXT_SOURCE = Object.freeze({
  JWT:         "authenticated_session",  // JWT token claim
  FRONTEND:    "frontend_router",        // Sent by frontend (hint only)
  DB_CACHE:    "db_cache",              // Resolved from DB with caching
  DEFAULT:     "default",              // System default value
  DERIVED:     "server_derived",       // Computed server-side from role/perms
});

// ── VIEW_TITLES mirror (matches TopNavbar.js) ─────────────────────────────
// Used as a fallback — if frontend sends route but no page label,
// we resolve it server-side. This list is intentionally kept in sync with
// the frontend VIEW_TITLES constant.
const VIEW_TITLE_MAP = {
  adminDashboard:           "Dashboard",
  facultyDashboard:         "Dashboard",
  studentDashboard:         "Dashboard",
  userManagement:           "Manage Users",
  excelManager:             "Data Manager",
  moduleManager:            "Add New Module",
  addData:                  "Add Data",
  studentRecords:           "My Records",
  facultyData:              "Faculty Data",
  userProfile:              "My Profile",
  assignedModules:          "My Modules",
  queueDashboard:           "Processing Queue",
  aiCopilot:                "AI Copilot",
  institutionalIntelligence:"Institutional Intelligence",
  documentVault:            "Document Vault",
  exportCenter:             "Export Center",
  archivalConsole:          "Archival Console",
  auditTrail:               "Audit Trail",
};

// ─────────────────────────────────────────────────────────────────────────────
// ContextBuilder
// ─────────────────────────────────────────────────────────────────────────────
class ContextBuilder {
  /**
   * Build an immutable ContextSnapshot from an Express request.
   *
   * @param {object} req — Express request (must have req.user from authenticateToken)
   * @returns {ContextSnapshot}
   * @throws {AgentError} AUTHENTICATION_REQUIRED if req.user is missing
   */
  static build(req) {
    // ── 0. Authentication guard ─────────────────────────────────────────────
    if (!req.user || !req.user.userId) {
      throw AgentErrors.authRequired(
        "ContextBuilder: req.user not available — authenticateToken must run first"
      );
    }

    const jwtUser = req.user;
    const body    = req.body || {};

    // ── 1. Request-scoped IDs ───────────────────────────────────────────────
    const requestId      = randomUUID();
    const conversationId = sanitizeId(body.conversationId) ||
                           sanitizeId(body.sessionId)      || null;
    const sessionId      = jwtUser.sessionId || randomUUID();

    // ── 2. Trusted user context (ONLY from JWT) ─────────────────────────────
    const userContext = {
      id:          jwtUser.userId,
      mongoId:     jwtUser._id           || null,
      role:        jwtUser.role          || "student",
      username:    jwtUser.username      || null,
      name:        null,   // Filled by ContextEnricher (DB read)
      displayName: jwtUser.username      || null,  // Enriched later with real name
      email:       null,   // Not in JWT — filled by ContextEnricher if needed
      instituteId: jwtUser.instituteName || null,
      departmentId:jwtUser.department    || null,
      permissions: Array.isArray(jwtUser.permissions) ? [...jwtUser.permissions] : [],
    };

    // ── 3. Application context hints (from frontend body — NOT trusted for auth) ──
    // Frontend sends either locationContext (new) or workspaceContext (legacy)
    const locHint      = sanitizeLocationHint(body.locationContext || body.workspaceContext || {});
    const rawRoute     = locHint.route     || null;
    const rawPage      = locHint.page      || null;
    const rawModuleId  = locHint.moduleId  || locHint.module_id   || null;
    const rawFormId    = locHint.formId    || locHint.form_id     || null;
    const rawYear      = locHint.academicYear || null;

    // Resolve page label: prefer explicit page, then resolve from route using server map
    const resolvedPage = rawPage || (rawRoute ? VIEW_TITLE_MAP[rawRoute] : null) || null;

    // ── 4. Context sources + status per field ───────────────────────────────
    const contextSources = {
      userId:        CONTEXT_SOURCE.JWT,
      role:          CONTEXT_SOURCE.JWT,
      institutionId: CONTEXT_SOURCE.JWT,
      departmentId:  CONTEXT_SOURCE.JWT,
      permissions:   CONTEXT_SOURCE.JWT,
      route:         rawRoute     ? CONTEXT_SOURCE.FRONTEND : CONTEXT_SOURCE.DEFAULT,
      page:          resolvedPage ? CONTEXT_SOURCE.FRONTEND : CONTEXT_SOURCE.DEFAULT,
      moduleId:      rawModuleId  ? CONTEXT_SOURCE.FRONTEND : CONTEXT_SOURCE.DEFAULT,
      formId:        rawFormId    ? CONTEXT_SOURCE.FRONTEND : CONTEXT_SOURCE.DEFAULT,
      academicYear:  rawYear      ? CONTEXT_SOURCE.FRONTEND : CONTEXT_SOURCE.UNKNOWN,
    };

    const contextStatus = {
      userId:        CONTEXT_STATUS.KNOWN,
      role:          CONTEXT_STATUS.KNOWN,
      institutionId: userContext.instituteId ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      departmentId:  userContext.departmentId ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      route:         rawRoute     ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      page:          resolvedPage ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      moduleId:      rawModuleId  ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      formId:        rawFormId    ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
      academicYear:  rawYear      ? CONTEXT_STATUS.KNOWN : CONTEXT_STATUS.UNKNOWN,
    };

    // ── 5. Message ──────────────────────────────────────────────────────────
    const userMessage = sanitizeMessage(body.message);

    // ── 6. Build AgentContext ───────────────────────────────────────────────
    const agentContext = new AgentContext({
      requestId,
      sessionId,
      conversationId,
      user: userContext,
      location: {
        route:        rawRoute,
        page:         resolvedPage,
        moduleId:     rawModuleId,
        formId:       rawFormId,
        academicYear: rawYear,
      },
      task: {
        userPrompt: userMessage,
      },
      capabilities: deriveCapabilities(userContext.role, userContext.permissions),
      // Extension fields for Step 2
      contextSources,
      contextStatus,
    });

    // Return as immutable snapshot
    return Object.freeze(new ContextSnapshot(agentContext, requestId));
  }

  /**
   * Validate that a body contains a usable message.
   */
  static hasMessage(req) {
    return typeof req.body?.message === "string" && req.body.message.trim().length > 0;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ContextSnapshot — wraps AgentContext, adds snapshot metadata
// ─────────────────────────────────────────────────────────────────────────────
class ContextSnapshot {
  constructor(agentContext, requestId) {
    this._ctx       = agentContext;
    this.requestId  = requestId;
    this.snapshotAt = new Date().toISOString();

    // Expose all AgentContext fields directly
    Object.assign(this, agentContext);
  }

  /**
   * Get a client-safe debug representation.
   * Used by /api/agent/trace diagnostic endpoint.
   * NEVER include passwords, tokens, permissions details.
   */
  toDebugSafe() {
    return {
      requestId:      this.requestId,
      snapshotAt:     this.snapshotAt,
      user: {
        id:          this.user.id,
        role:        this.user.role,
        username:    this.user.username,
        displayName: this.user.displayName,
        name:        this.user.name,
        instituteId: this.user.instituteId,
        departmentId:this.user.departmentId,
      },
      location: { ...this.location },
      contextSources: this.contextSources || {},
      contextStatus:  this.contextStatus  || {},
      task: {
        messageLength: this.task?.userPrompt?.length || 0,
        intent:        this.task?.intent || null,
      },
    };
  }

  /**
   * Get a log-safe summary (single line, no sensitive data).
   */
  toLogLine() {
    return {
      requestId:   this.requestId,
      userId:      this.user.id,
      role:        this.user.role,
      instituteId: this.user.instituteId,
      page:        this.location?.page,
      route:       this.location?.route,
      moduleId:    this.location?.moduleId,
      formId:      this.location?.formId,
      academicYear:this.location?.academicYear,
      msgLen:      this.task?.userPrompt?.length || 0,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const ADMIN_ROLES   = new Set(["super_admin", "university_admin", "institute_admin", "admin"]);
const FACULTY_ROLES = new Set(["faculty", "admin", "institute_admin", "university_admin", "super_admin"]);

function deriveCapabilities(role, permissions) {
  const isAdmin   = ADMIN_ROLES.has(role);
  const isFaculty = FACULTY_ROLES.has(role);
  const isSuper   = role === "super_admin" || role === "university_admin";

  const caps = {
    canReadData:         isFaculty || isAdmin,
    canWriteData:        isAdmin,
    canGenerateFiles:    isFaculty || isAdmin,
    canModifyRecords:    isAdmin,
    canManageModules:    isAdmin,
    canManageUsers:      isAdmin,
    canManageCredentials:false,
    canViewAnalytics:    isAdmin,
    canManageInstitute:  isSuper,
  };

  for (const perm of permissions) {
    if (perm === "data.read")      caps.canReadData      = true;
    if (perm === "data.write")     caps.canWriteData     = true;
    if (perm === "files.generate") caps.canGenerateFiles = true;
    if (perm === "records.modify") caps.canModifyRecords = true;
    if (perm === "modules.manage") caps.canManageModules = true;
    if (perm === "analytics.view") caps.canViewAnalytics = true;
  }

  return caps;
}

function sanitizeString(val, maxLen = 500) {
  if (val === null || val === undefined) return null;
  if (typeof val !== "string") return null;
  return val.replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, "").slice(0, maxLen) || null;
}

function sanitizeId(val) {
  return sanitizeString(val, 128);
}

function sanitizeMessage(val) {
  return sanitizeString(val, 4000) || "";
}

function sanitizeLocationHint(hint) {
  if (!hint || typeof hint !== "object" || Array.isArray(hint)) return {};
  return {
    route:        sanitizeString(hint.route       || hint.currentView),
    page:         sanitizeString(hint.page        || hint.pageName),
    moduleId:     sanitizeString(hint.moduleId    || hint.module_id),
    formId:       sanitizeString(hint.formId      || hint.form_id),
    academicYear: sanitizeString(hint.academicYear|| hint.academic_year),
  };
}

module.exports = { ContextBuilder, ContextSnapshot, CONTEXT_STATUS, CONTEXT_SOURCE, VIEW_TITLE_MAP };
