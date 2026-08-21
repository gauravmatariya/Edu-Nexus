/**
 * agent/tasks/ResumeAuthValidator.js — Permission + confirmation recheck on resume.
 *
 * Step 11: Authorization Recheck on Resume.
 *
 * CRITICAL: When a background task resumes, permissions from the TIME OF CREATION
 * are NOT used. We always re-fetch the current User from DB and rebuild
 * PermissionResolver fresh.
 *
 * Checks performed on every resume:
 *   1. User still exists and is active
 *   2. Institute scope unchanged
 *   3. Required permissions still present
 *   4. Confirmation still valid (not expired, not revoked)
 */

"use strict";

const { User }              = require("../../models/User");
const { PermissionResolver } = require("../permissions/PermissionResolver");
const AgentTask             = require("../../models/AgentTask");
const { AgentTaskStateMachine, TASK_STATES } = require("./AgentTaskStateMachine");
const logger                = require("../../utils/logger");

// ── Validation result ─────────────────────────────────────────────────────
class AuthValidationResult {
  constructor(ok, reason = null, code = null) {
    this.ok     = ok;
    this.reason = reason;
    this.code   = code;
  }
  static pass()                  { return new AuthValidationResult(true); }
  static fail(reason, code)      { return new AuthValidationResult(false, reason, code); }
}

class ResumeAuthValidator {
  /**
   * Full authorization recheck before resuming / starting a new batch.
   *
   * @param {object} task — AgentTask document (lean)
   * @returns {AuthValidationResult}
   */
  static async validate(task) {
    // ── 1. Re-fetch user from DB (NEVER use cached creation-time user) ─────
    // NOTE: user_id in AgentTask is a UUID string (user.userId), NOT MongoDB _id
    const user = await User.findOne({ userId: task.user_id })
      .select("_id userId role instituteName permissions isActive isLocked")
      .lean();

    if (!user) {
      return AuthValidationResult.fail("User account no longer exists", "USER_NOT_FOUND");
    }

    if (user.isLocked || user.isActive === false) {
      return AuthValidationResult.fail("User account is locked or inactive", "USER_INACTIVE");
    }

    // ── 2. Institute scope check ──────────────────────────────────────────
    const currentInstitute = user.instituteName || "";
    if (task.institute_id && currentInstitute !== task.institute_id) {
      return AuthValidationResult.fail(
        "User's institute has changed since task was created",
        "INSTITUTE_CHANGED"
      );
    }

    // ── 3. Rebuild PermissionResolver from current role ────────────────────
    const resolver = PermissionResolver.fromUser({
      userId:      user._id.toString(),
      role:        user.role,
      permissions: user.permissions || [],
    });

    // ── 4. Check required permissions (basic set for any task) ────────────
    // A task may have required_permissions stored; if not, check baseline
    const requiredPerms = task.required_permissions || [];
    for (const perm of requiredPerms) {
      if (!resolver.has(perm)) {
        return AuthValidationResult.fail(
          `Required permission revoked: ${perm}`,
          "PERMISSION_REVOKED"
        );
      }
    }

    // ── 5. Confirmation validity check ────────────────────────────────────
    if (task.requires_confirmation) {
      const conf = task.confirmation_state;

      if (!conf || !conf.is_valid) {
        return AuthValidationResult.fail(
          "Task requires confirmation but no valid confirmation exists",
          "CONFIRMATION_MISSING"
        );
      }

      if (conf.expires_at && new Date(conf.expires_at) < new Date()) {
        return AuthValidationResult.fail(
          "Confirmation has expired — user must re-confirm",
          "CONFIRMATION_EXPIRED"
        );
      }

      // Confirm same user approved
      if (conf.confirmed_by && conf.confirmed_by !== task.user_id) {
        return AuthValidationResult.fail(
          "Confirmation was issued to a different user",
          "CONFIRMATION_USER_MISMATCH"
        );
      }
    }

    logger.info("[ResumeAuthValidator] Auth recheck passed", {
      taskId: task._id?.toString(), userId: task.user_id, role: user.role,
    });
    return AuthValidationResult.pass();
  }

  /**
   * Validate and automatically transition task to BLOCKED if auth fails.
   * Returns true if valid, false if blocked.
   */
  static async validateAndBlock(taskDoc) {
    const result = await ResumeAuthValidator.validate(taskDoc);
    if (result.ok) return true;

    logger.warn("[ResumeAuthValidator] Auth failed — blocking task", {
      taskId: taskDoc._id?.toString(), reason: result.reason, code: result.code,
    });

    const isConfirmationIssue = result.code === "CONFIRMATION_EXPIRED" || result.code === "CONFIRMATION_MISSING";
    const targetState = isConfirmationIssue
      ? TASK_STATES.WAITING_FOR_CONFIRMATION
      : TASK_STATES.BLOCKED;

    await AgentTaskStateMachine.transitionIfValid(
      taskDoc._id.toString(),
      taskDoc.status,
      targetState,
      {
        failure_reason: result.reason,
        requires_confirmation: isConfirmationIssue ? true : taskDoc.requires_confirmation,
      },
      { userId: taskDoc.user_id, reason: result.code }
    );

    return false;
  }
}

module.exports = { ResumeAuthValidator, AuthValidationResult };
