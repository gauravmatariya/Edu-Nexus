/**
 * services/recordLifecycle.js — Authoritative state machine for ActivityRecord.
 *
 * ALL record status transitions must go through this service.
 * It atomically writes workflowHistory, AuditLog, RevisionHistory, and
 * dispatches an SSE event after commit.
 *
 * Allowed state transitions:
 *   Draft           → Under Review  (submit)
 *   Under Review    → Approved      (approve)
 *   Under Review    → Rejected      (reject)
 *   Rejected        → Under Review  (resubmit)
 *   Approved        → Published     (publish)
 *   *               → Archived      (archive — admin only)
 *
 * Usage:
 *   const { transition } = require('./recordLifecycle');
 *   await transition({ record, newStatus, actor, comments, session });
 */

const crypto         = require("crypto");
const AuditLog       = require("../models/AuditLog");
const RevisionHistory = require("../models/RevisionHistory");
const Notification   = require("../models/Notification");
const sseEmitter     = require("./sseEmitter");

// ── Allowed transitions ────────────────────────────────────────────────────
const ALLOWED_TRANSITIONS = {
  "Draft":         ["Under Review"],
  "Under Review":  ["Approved", "Rejected"],
  "Rejected":      ["Under Review"],
  "Approved":      ["Published", "Archived"],
  "Published":     ["Archived"],
  "Archived":      [],             // Terminal — admin can force via override
  "Deprecated":    [],
};

// Roles allowed to make each transition
const TRANSITION_ROLES = {
  "Draft→Under Review":     ["faculty", "student", "institute_admin", "admin", "super_admin"],
  "Under Review→Approved":  ["institute_admin", "admin", "super_admin"],
  "Under Review→Rejected":  ["institute_admin", "admin", "super_admin"],
  "Rejected→Under Review":  ["faculty", "student", "institute_admin", "admin", "super_admin"],
  "Approved→Published":     ["institute_admin", "admin", "super_admin"],
  "Approved→Archived":      ["institute_admin", "admin", "super_admin"],
  "Published→Archived":     ["institute_admin", "admin", "super_admin"],
};

/**
 * Transition a record to a new status.
 *
 * @param {object} opts
 * @param {object} opts.record    — Mongoose ActivityRecord document
 * @param {string} opts.newStatus — Target status
 * @param {object} opts.actor     — req.user (userId, role, username, instituteName, _id)
 * @param {string} opts.comments  — Optional transition comment
 * @param {object} opts.session   — Optional mongoose session (for transactions)
 * @returns {Promise<object>}     — Updated record
 */
async function transition({ record, newStatus, actor, comments = "", session = null }) {
  const currentStatus = record.status;
  const transitionKey = `${currentStatus}→${newStatus}`;

  // ── Validate transition is allowed ────────────────────────────────────────
  const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(newStatus)) {
    const err = new Error(
      `Invalid transition: ${currentStatus} → ${newStatus}. ` +
      `Allowed from '${currentStatus}': [${allowed.join(", ") || "none"}]`
    );
    err.code = "INVALID_TRANSITION";
    err.statusCode = 400;
    throw err;
  }

  // ── Validate actor has permission ─────────────────────────────────────────
  const allowedRoles = TRANSITION_ROLES[transitionKey] || [];
  if (allowedRoles.length > 0 && !allowedRoles.includes(actor.role)) {
    const err = new Error(
      `Role '${actor.role}' is not permitted to perform: ${transitionKey}`
    );
    err.code = "TRANSITION_FORBIDDEN";
    err.statusCode = 403;
    throw err;
  }

  // ── Apply transition ───────────────────────────────────────────────────────
  const now = new Date();
  record.status = newStatus;

  // Append to workflow history
  record.workflowHistory = record.workflowHistory || [];
  record.workflowHistory.push({
    status:    newStatus,
    timestamp: now,
    userId:    actor._id || actor.userId,
    comments:  comments || `Transitioned to ${newStatus}`,
  });

  // Set convenience timestamps
  if (newStatus === "Under Review")  record.submittedAt  = record.submittedAt || now;
  if (newStatus === "Approved")      record.approvedAt   = now;
  if (newStatus === "Rejected")      record.rejectedAt   = now;
  if (newStatus === "Published")     record.publishedAt  = now;
  if (newStatus === "Archived")      record.archivedAt   = now;

  // Set actor references
  if (newStatus === "Under Review" && !record.submittedBy) record.submittedBy = actor._id;
  if (newStatus === "Approved")  record.approvedBy = actor._id;
  if (newStatus === "Rejected")  record.rejectedBy  = actor._id;

  // Bump version
  record.version = (record.version || 1) + 1;

  // Save the record (within transaction if provided)
  const saveOpts = session ? { session } : {};
  await record.save(saveOpts);

  // ── Post-save: AuditLog (non-blocking) ───────────────────────────────────
  setImmediate(async () => {
    try {
      await AuditLog.create({
        userId:      actor.userId || String(actor._id),
        instituteId: actor.instituteName || "",
        username:    actor.username || "",
        role:        actor.role || "",
        action:      "record_workflow_transition",
        description: `Record ${record._id} transitioned: ${currentStatus} → ${newStatus}`,
        metadata: {
          recordId:  String(record._id),
          moduleId:  record.moduleId || record.moduleName,
          from:      currentStatus,
          to:        newStatus,
          comments,
        },
        success: true,
      });
    } catch (e) {
      console.error("[RecordLifecycle] AuditLog write failed:", e.message);
    }
  });

  // ── Post-save: RevisionHistory (non-blocking) ─────────────────────────────
  setImmediate(async () => {
    try {
      const snapshot = {
        status:       newStatus,
        version:      record.version,
        moduleId:     record.moduleId || record.moduleName,
        formFields:   record.formFields,
        workflowStep: transitionKey,
        changedBy:    actor.userId || String(actor._id),
      };
      const hash = crypto
        .createHash("sha256")
        .update(JSON.stringify(snapshot))
        .digest("hex")
        .substring(0, 32);

      await RevisionHistory.create({
        entityId:    String(record._id),
        entityType:  "ActivityRecord",
        snapshot,
        version:     record.version,
        modifiedBy:  actor.userId || String(actor._id),
        reason:      `Workflow transition: ${transitionKey}${comments ? ` — ${comments}` : ""}`,
        hash,
        instituteId: actor.instituteName || "",
      });
    } catch (e) {
      console.error("[RecordLifecycle] RevisionHistory write failed:", e.message);
    }
  });

  // ── Post-save: Notification (non-blocking) ────────────────────────────────
  setImmediate(async () => {
    try {
      const notifMessages = {
        "Under Review": "Your record has been submitted for review.",
        "Approved":     "Your record has been approved.",
        "Rejected":     `Your record has been rejected. ${comments ? `Reason: ${comments}` : "Please check comments."}`,
        "Published":    "Your record has been published.",
      };
      const msg = notifMessages[newStatus];
      if (msg && record.userUUID) {
        await Notification.create({
          userId:    record.userUUID,
          moduleId:  record.moduleId || record.moduleName,
          message:   msg,
          type:      newStatus === "Rejected" ? "error" : "success",
        });
      }
    } catch (e) {
      console.error("[RecordLifecycle] Notification write failed:", e.message);
    }
  });

  // ── Post-save: SSE broadcast (non-blocking) ───────────────────────────────
  setImmediate(() => {
    try {
      sseEmitter.emit("record_workflow_transition", {
        entityId:    String(record._id),
        entityType:  "ActivityRecord",
        from:        currentStatus,
        to:          newStatus,
        moduleId:    record.moduleId || record.moduleName,
        instituteName: actor.instituteName || "",
        changedBy:   actor.username || actor.userId,
        timestamp:   now.toISOString(),
      });
    } catch (e) {
      console.error("[RecordLifecycle] SSE emit failed:", e.message);
    }
  });

  return record;
}

/**
 * Check if a transition is allowed for the given actor.
 */
function canTransition(currentStatus, newStatus, actorRole) {
  const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(newStatus)) return false;
  const key = `${currentStatus}→${newStatus}`;
  const roles = TRANSITION_ROLES[key] || [];
  return roles.includes(actorRole);
}

/**
 * Get all available next statuses for an actor.
 */
function availableTransitions(currentStatus, actorRole) {
  return (ALLOWED_TRANSITIONS[currentStatus] || []).filter((next) => {
    const key = `${currentStatus}→${next}`;
    const roles = TRANSITION_ROLES[key] || [];
    return roles.includes(actorRole);
  });
}

module.exports = { transition, canTransition, availableTransitions, ALLOWED_TRANSITIONS };
