/**
 * services/moduleLifecycle.js — Authoritative state machine for Module lifecycle.
 *
 * Allowed transitions:
 *   Draft       → Active      (activate — admin)
 *   Active      → Archived    (archive — admin)
 *   Active      → Deprecated  (deprecate — admin)
 *   Archived    → Active      (restore — super_admin)
 *   Deprecated  → Archived    (archive — admin)
 *
 * Usage:
 *   const { transition } = require('./moduleLifecycle');
 *   await moduleLifecycle.transition({ module, newStatus, actor, reason });
 */

const AuditLog   = require("../models/AuditLog");
const sseEmitter = require("./sseEmitter");

const ALLOWED_TRANSITIONS = {
  "Draft":      ["Active"],
  "Active":     ["Archived", "Deprecated"],
  "Archived":   ["Active"],
  "Deprecated": ["Archived"],
};

const TRANSITION_ROLES = {
  "Draft→Active":        ["institute_admin", "admin", "super_admin"],
  "Active→Archived":     ["institute_admin", "admin", "super_admin"],
  "Active→Deprecated":   ["admin", "super_admin"],
  "Archived→Active":     ["admin", "super_admin"],
  "Deprecated→Archived": ["admin", "super_admin"],
};

/**
 * Transition a Module document to a new lifecycle status.
 */
async function transition({ module, newStatus, actor, reason = "" }) {
  const currentStatus = module.lifecycleStatus || "Active";
  const transitionKey = `${currentStatus}→${newStatus}`;

  const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(newStatus)) {
    const err = new Error(
      `Invalid module lifecycle transition: ${currentStatus} → ${newStatus}. ` +
      `Allowed: [${allowed.join(", ") || "none"}]`
    );
    err.code    = "INVALID_MODULE_TRANSITION";
    err.statusCode = 400;
    throw err;
  }

  const allowedRoles = TRANSITION_ROLES[transitionKey] || [];
  if (allowedRoles.length > 0 && !allowedRoles.includes(actor.role)) {
    const err = new Error(
      `Role '${actor.role}' cannot perform: ${transitionKey}`
    );
    err.code    = "MODULE_TRANSITION_FORBIDDEN";
    err.statusCode = 403;
    throw err;
  }

  const now = new Date();
  module.lifecycleStatus = newStatus;

  module.lifecycleHistory = module.lifecycleHistory || [];
  module.lifecycleHistory.push({
    status:    newStatus,
    timestamp: now,
    changedBy: actor.userId || String(actor._id),
    reason:    reason || `Transitioned to ${newStatus}`,
  });

  // Set convenience timestamps
  if (newStatus === "Active")      module.activatedAt   = now;
  if (newStatus === "Archived")    module.archivedAt    = now;
  if (newStatus === "Deprecated")  module.deprecatedAt  = now;

  await module.save();

  // AuditLog (non-blocking)
  setImmediate(async () => {
    try {
      await AuditLog.create({
        userId:      actor.userId || String(actor._id),
        instituteId: actor.instituteName || "",
        username:    actor.username || "",
        role:        actor.role || "",
        action:      "module_lifecycle_changed",
        description: `Module '${module.name}' lifecycle: ${currentStatus} → ${newStatus}`,
        metadata: {
          moduleId: module.moduleId,
          from:     currentStatus,
          to:       newStatus,
          reason,
        },
        success: true,
      });
    } catch (e) {
      console.error("[ModuleLifecycle] AuditLog write failed:", e.message);
    }
  });

  // SSE broadcast
  setImmediate(() => {
    try {
      sseEmitter.emit("module_lifecycle_changed", {
        entityId:     module.moduleId,
        entityType:   "Module",
        from:         currentStatus,
        to:           newStatus,
        moduleName:   module.name,
        instituteName: actor.instituteName || "",
        changedBy:    actor.username || actor.userId,
        timestamp:    now.toISOString(),
      });
    } catch (e) {
      console.error("[ModuleLifecycle] SSE emit failed:", e.message);
    }
  });

  return module;
}

function canTransition(currentStatus, newStatus, actorRole) {
  const allowed = ALLOWED_TRANSITIONS[currentStatus || "Active"] || [];
  if (!allowed.includes(newStatus)) return false;
  const key   = `${currentStatus}→${newStatus}`;
  const roles = TRANSITION_ROLES[key] || [];
  return roles.includes(actorRole);
}

function availableTransitions(currentStatus, actorRole) {
  return (ALLOWED_TRANSITIONS[currentStatus || "Active"] || []).filter((next) => {
    const key   = `${currentStatus}→${next}`;
    const roles = TRANSITION_ROLES[key] || [];
    return roles.includes(actorRole);
  });
}

module.exports = { transition, canTransition, availableTransitions };
