/**
 * middleware/rbac.js — Granular Role-Based Access Control middleware.
 *
 * Provides fine-grained authorization beyond simple role checks:
 *
 *   requirePermission(action, resource)
 *     Checks user.permissions[] overrides, then falls back to role defaults.
 *     Blocks with 403 if neither grants the action.
 *
 *   requireOwnership(Model, idParam, ownerFields)
 *     Fetches the resource from DB and verifies the requesting user owns it
 *     or shares the same department/institute.
 *
 *   requireInstituteScope
 *     Verifies cross-institute data access based on role hierarchy.
 *     Replaces scattered isInstituteAllowed() calls.
 *
 *   requireApprovalAuthority(allowedStatuses)
 *     Verifies the user has the right to approve/reject records.
 *
 * All functions must be used AFTER authenticateToken.
 */

const logger  = require("../utils/logger");
const metrics = require("../config/metrics");

// ── Default role → permissions map ────────────────────────────────────────
// Each permission is "action:resource" e.g. "read:module", "approve:record"
const ROLE_PERMISSIONS = {
  super_admin: ["*"], // All permissions

  university_admin: [
    "read:module", "write:module", "delete:module",
    "read:record", "write:record", "approve:record", "reject:record",
    "read:user", "write:user", "delete:user",
    "read:knowledge", "write:knowledge", "delete:knowledge",
    "read:analytics", "read:accreditation",
    "read:backup", "write:backup",
    "read:audit",
  ],

  institute_admin: [
    "read:module", "write:module",
    "read:record", "write:record", "approve:record", "reject:record",
    "read:user", "write:user",
    "read:knowledge", "write:knowledge",
    "read:analytics", "read:accreditation",
    "read:backup", "write:backup",
    "read:audit",
  ],

  admin: [
    "read:module", "write:module",
    "read:record", "write:record", "approve:record", "reject:record",
    "read:user",
    "read:knowledge", "write:knowledge",
    "read:analytics",
    "read:backup",
  ],

  faculty: [
    "read:module",
    "read:record", "write:record",
    "read:knowledge", "write:knowledge",
  ],

  student: [
    "read:module",
    "read:record", "write:record",
    "read:knowledge",
  ],
};

/**
 * Check if a role has a specific permission.
 * Supports wildcard: "*" grants everything.
 * Also checks user.permissions[] for per-user overrides.
 */
function hasPermission(user, action, resource) {
  const key = `${action}:${resource}`;

  // Per-user overrides take precedence
  if (Array.isArray(user.permissions) && user.permissions.length) {
    if (user.permissions.includes("*") || user.permissions.includes(key)) return true;
    // Check deny overrides (prefix with !)
    if (user.permissions.includes(`!${key}`)) return false;
  }

  const rolePerms = ROLE_PERMISSIONS[user.role] || [];
  return rolePerms.includes("*") || rolePerms.includes(key);
}

// ── requirePermission ─────────────────────────────────────────────────────
/**
 * Middleware factory that checks if req.user can perform action on resource.
 *
 * @param {string} action   — e.g. "read", "write", "approve", "delete"
 * @param {string} resource — e.g. "module", "record", "user", "knowledge"
 */
const requirePermission = (action, resource) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required." });
  }

  if (!hasPermission(req.user, action, resource)) {
    metrics.inc("auth_failures");
    logger.warn("Permission denied", {
      traceId:  req.traceId,
      userId:   req.user.userId,
      role:     req.user.role,
      action,
      resource,
      path:     req.originalUrl,
    });
    return res.status(403).json({
      error:   "Forbidden",
      details: `You do not have '${action}' permission on '${resource}'.`,
    });
  }

  next();
};

// ── requireOwnership ──────────────────────────────────────────────────────
/**
 * Middleware factory that verifies the requesting user owns the resource.
 *
 * @param {Model}    Model       — Mongoose model to look up
 * @param {string}   idParam     — req.params key for the resource ID (default: "id")
 * @param {string[]} ownerFields — Document fields to check against req.user
 *                                  (default: ["userId"])
 *
 * Admin roles (super_admin, university_admin, institute_admin, admin)
 * always bypass ownership checks.
 */
const ADMIN_ROLES = new Set(["super_admin", "university_admin", "institute_admin", "admin"]);

const requireOwnership = (Model, idParam = "id", ownerFields = ["userId"]) =>
  async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required." });

    // Admins bypass ownership
    if (ADMIN_ROLES.has(req.user.role)) return next();

    const resourceId = req.params[idParam];
    if (!resourceId) return res.status(400).json({ error: "Resource ID is required." });

    try {
      const doc = await Model.findById(resourceId).lean();
      if (!doc) return res.status(404).json({ error: "Resource not found." });

      // Check each owner field
      const isOwner = ownerFields.some((field) => {
        const docVal = doc[field]?.toString();
        const userVal = req.user[field]?.toString() || req.user.userId?.toString();
        return docVal && userVal && docVal === userVal;
      });

      // Faculty can also access resources in the same department
      const sameDept = req.user.role === "faculty"
        && doc.department
        && doc.department === req.user.department;

      if (!isOwner && !sameDept) {
        metrics.inc("auth_failures");
        logger.warn("Ownership check failed", {
          traceId:    req.traceId,
          userId:     req.user.userId,
          resourceId,
          model:      Model.modelName,
        });
        return res.status(403).json({
          error:   "Forbidden",
          details: "You do not have access to this resource.",
        });
      }

      // Attach the loaded resource to req for downstream handlers
      req.resource = doc;
      next();
    } catch (err) {
      logger.error("requireOwnership DB error", { err: err.message, traceId: req.traceId });
      res.status(500).json({ error: "Access check failed." });
    }
  };

// ── requireInstituteScope ─────────────────────────────────────────────────
/**
 * Prevents cross-institute data leakage.
 *
 * Uses targetInstituteField from req.query, req.params, or req.body
 * (in that order) to determine which institute is being accessed.
 *
 * super_admin and university_admin may access any institute.
 * institute_admin and below may only access their own institute.
 *
 * @param {string} targetInstituteField — field name containing target instituteName
 */
const requireInstituteScope = (targetInstituteField = "instituteName") =>
  (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required." });

    const { role, instituteName } = req.user;

    // Super admins and university admins have cross-institute access
    if (role === "super_admin" || role === "university_admin") return next();

    // Find the target institute from request
    const targetInstitute =
      req.params[targetInstituteField] ||
      req.query[targetInstituteField]  ||
      req.body?.[targetInstituteField];

    if (targetInstitute && targetInstitute !== instituteName) {
      metrics.inc("auth_failures");
      logger.warn("Cross-institute access denied", {
        traceId:         req.traceId,
        userId:          req.user.userId,
        userInstitute:   instituteName,
        targetInstitute,
        role,
      });
      return res.status(403).json({
        error:   "Forbidden",
        details: "You can only access data within your own institution.",
      });
    }

    next();
  };

// ── requireApprovalAuthority ──────────────────────────────────────────────
/**
 * Verifies the user can approve/reject records.
 * Only admin roles have approval authority by default.
 */
const requireApprovalAuthority = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: "Authentication required." });

  const canApprove = ADMIN_ROLES.has(req.user.role) ||
    hasPermission(req.user, "approve", "record");

  if (!canApprove) {
    return res.status(403).json({
      error:   "Forbidden",
      details: "You do not have approval authority for records.",
    });
  }

  next();
};

module.exports = {
  requirePermission,
  requireOwnership,
  requireInstituteScope,
  requireApprovalAuthority,
  hasPermission,
  ROLE_PERMISSIONS,
};
