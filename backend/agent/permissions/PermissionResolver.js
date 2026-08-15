/**
 * agent/permissions/PermissionResolver.js — Server-Side Permission/Capability Resolver
 *
 * SECURITY-CRITICAL FILE.
 *
 * This is the ONLY place in the agent runtime that resolves what a given
 * authenticated user is allowed to do. It must NEVER be influenced by
 * client-supplied input.
 *
 * Rules:
 *   1. Only operates on req.user (server-side, set by authenticateToken)
 *   2. Permissions are additive from role baseline + per-user overrides
 *   3. AI cannot override permission decisions
 *   4. Sensitive actions (credential change, destructive ops) always require
 *      dedicated secured workflow — never available through AI agent directly
 */

"use strict";

// ── Permission Strings ────────────────────────────────────────────────────
const PERMISSIONS = Object.freeze({
  // Data
  FACULTY_READ:        "faculty.read",
  FACULTY_WRITE:       "faculty.write",
  STUDENT_READ:        "student.read",
  STUDENT_WRITE:       "student.write",

  // Modules and Forms
  MODULE_READ:         "module.read",
  MODULE_WRITE:        "module.write",
  FORM_READ:           "form.read",
  FORM_WRITE:          "form.write",

  // Submissions
  SUBMISSION_READ:     "submission.read",
  SUBMISSION_WRITE:    "submission.write",

  // Data Manager
  DATA_MANAGER_READ:   "data_manager.read",
  DATA_MANAGER_WRITE:  "data_manager.write",

  // Notifications
  NOTIFICATION_READ:   "notification.read",
  NOTIFICATION_WRITE:  "notification.write",

  // Users
  USER_READ:           "user.read",
  USER_WRITE:          "user.write",

  // Files
  FILE_GENERATE:       "file.generate",

  // Analytics
  ANALYTICS_READ:      "analytics.read",

  // Admin
  INSTITUTE_MANAGE:    "institute.manage",

  // SECURITY-SENSITIVE — never auto-granted by AI
  CREDENTIAL_CHANGE:   "credential.change",
});

// ── Risk Levels for Tool/Action Execution ─────────────────────────────────
const RISK_LEVELS = Object.freeze({
  READ:              "read",
  WRITE:             "write",
  DESTRUCTIVE:       "destructive",
  SECURITY_SENSITIVE:"security_sensitive",
});

// ── Role Baseline Permissions ─────────────────────────────────────────────
const ROLE_BASELINE = Object.freeze({
  student: [
    PERMISSIONS.SUBMISSION_READ,
    PERMISSIONS.FORM_READ,
    PERMISSIONS.MODULE_READ,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  faculty: [
    PERMISSIONS.FACULTY_READ,
    PERMISSIONS.STUDENT_READ,
    PERMISSIONS.MODULE_READ,
    PERMISSIONS.FORM_READ,
    PERMISSIONS.FORM_WRITE,
    PERMISSIONS.SUBMISSION_READ,
    PERMISSIONS.SUBMISSION_WRITE,
    PERMISSIONS.DATA_MANAGER_READ,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.FILE_GENERATE,
  ],
  admin: [
    PERMISSIONS.FACULTY_READ,
    PERMISSIONS.FACULTY_WRITE,
    PERMISSIONS.STUDENT_READ,
    PERMISSIONS.STUDENT_WRITE,
    PERMISSIONS.MODULE_READ,
    PERMISSIONS.MODULE_WRITE,
    PERMISSIONS.FORM_READ,
    PERMISSIONS.FORM_WRITE,
    PERMISSIONS.SUBMISSION_READ,
    PERMISSIONS.SUBMISSION_WRITE,
    PERMISSIONS.DATA_MANAGER_READ,
    PERMISSIONS.DATA_MANAGER_WRITE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_WRITE,
    PERMISSIONS.USER_READ,
    PERMISSIONS.FILE_GENERATE,
    PERMISSIONS.ANALYTICS_READ,
  ],
  institute_admin: [
    PERMISSIONS.FACULTY_READ,
    PERMISSIONS.FACULTY_WRITE,
    PERMISSIONS.STUDENT_READ,
    PERMISSIONS.STUDENT_WRITE,
    PERMISSIONS.MODULE_READ,
    PERMISSIONS.MODULE_WRITE,
    PERMISSIONS.FORM_READ,
    PERMISSIONS.FORM_WRITE,
    PERMISSIONS.SUBMISSION_READ,
    PERMISSIONS.SUBMISSION_WRITE,
    PERMISSIONS.DATA_MANAGER_READ,
    PERMISSIONS.DATA_MANAGER_WRITE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_WRITE,
    PERMISSIONS.USER_READ,
    PERMISSIONS.USER_WRITE,
    PERMISSIONS.FILE_GENERATE,
    PERMISSIONS.ANALYTICS_READ,
    PERMISSIONS.INSTITUTE_MANAGE,
  ],
  university_admin: [
    ...Object.values(PERMISSIONS).filter(p => p !== PERMISSIONS.CREDENTIAL_CHANGE),
  ],
  super_admin: [
    ...Object.values(PERMISSIONS).filter(p => p !== PERMISSIONS.CREDENTIAL_CHANGE),
  ],
});

// ── PermissionResolver ────────────────────────────────────────────────────
class PermissionResolver {
  /**
   * Build a resolver from an authenticated user object.
   * MUST be called with req.user (server-side, never client input).
   *
   * @param {object} user — req.user from authenticateToken middleware
   * @returns {PermissionResolver}
   */
  static fromUser(user) {
    if (!user || !user.userId) {
      throw new Error("PermissionResolver.fromUser requires an authenticated req.user");
    }

    const role     = user.role || "student";
    const baseline = ROLE_BASELINE[role] || ROLE_BASELINE.student;
    const overrides = (user.permissions || []).filter(p => Object.values(PERMISSIONS).includes(p));

    // Merge baseline + per-user overrides (additive, deduplicated)
    const grantedSet = new Set([...baseline, ...overrides]);

    return new PermissionResolver(user.userId, role, grantedSet);
  }

  constructor(userId, role, grantedSet) {
    this._userId  = userId;
    this._role    = role;
    this._granted = grantedSet;
  }

  /**
   * Check if the user has a specific permission.
   * @param {string} permission — PERMISSIONS value
   * @returns {boolean}
   */
  has(permission) {
    return this._granted.has(permission);
  }

  /**
   * Check if the user has ALL of the specified permissions.
   */
  hasAll(permissions) {
    return permissions.every(p => this._granted.has(p));
  }

  /**
   * Check if the user has ANY of the specified permissions.
   */
  hasAny(permissions) {
    return permissions.some(p => this._granted.has(p));
  }

  /**
   * Require a permission — throws AgentError if denied.
   * @param {string} permission
   */
  require(permission) {
    if (!this.has(permission)) {
      const { AgentErrors } = require("../errors/AgentErrors");
      throw AgentErrors.permissionDenied(
        `User ${this._userId} (role: ${this._role}) lacks permission: ${permission}`
      );
    }
  }

  /**
   * Check if a tool/action at a given risk level is allowed.
   * SECURITY_SENSITIVE actions are ALWAYS blocked from AI-direct execution.
   *
   * @param {string} riskLevel — RISK_LEVELS value
   * @returns {boolean}
   */
  canExecuteAtRisk(riskLevel) {
    if (riskLevel === RISK_LEVELS.SECURITY_SENSITIVE) return false;
    if (riskLevel === RISK_LEVELS.DESTRUCTIVE) {
      return ["super_admin", "university_admin", "institute_admin"].includes(this._role);
    }
    if (riskLevel === RISK_LEVELS.WRITE) {
      return ["super_admin", "university_admin", "institute_admin", "admin"].includes(this._role);
    }
    return true; // READ level — always allowed if authenticated
  }

  get role() { return this._role; }
  get userId() { return this._userId; }

  /**
   * Get all granted permissions as array (for logging/diagnostics).
   */
  granted() {
    return [...this._granted];
  }
}

module.exports = { PermissionResolver, PERMISSIONS, RISK_LEVELS, ROLE_BASELINE };
