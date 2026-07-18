/**
 * services/auditService.js — Lightweight audit logging helper.
 *
 * Usage:
 *   const { logAudit } = require("../services/auditService");
 *   await logAudit("auto_fill", userId, instituteId, "Auto-filled 12/15 fields", { moduleId, filled: 12 });
 *
 * All writes are fire-and-forget by default to avoid blocking critical paths.
 */

const AuditLog = require("../models/AuditLog");

/**
 * Log an audit entry.
 *
 * @param {string} action       — One of AuditLog.action enum values
 * @param {string} userId       — User performing the action
 * @param {string} instituteId  — Institute scope
 * @param {string} description  — Human-readable description
 * @param {Object} [metadata]   — Structured context data
 * @param {Object} [extra]      — { username, role, ipAddress, success, durationMs }
 * @returns {Promise<void>}
 */
async function logAudit(action, userId, instituteId, description, metadata = {}, extra = {}) {
  try {
    await AuditLog.create({
      action,
      userId:      userId || "system",
      instituteId: instituteId || "",
      description,
      metadata,
      username:    extra.username || "",
      role:        extra.role || "",
      ipAddress:   extra.ipAddress || "",
      success:     extra.success !== undefined ? extra.success : true,
      durationMs:  extra.durationMs || 0,
    });
  } catch (err) {
    // Never let audit failures break the main flow
    console.error("[AuditService] Failed to log audit:", err.message);
  }
}

/**
 * Fire-and-forget variant — does not await the write.
 * Use in hot paths where audit logging must not add latency.
 */
function logAuditAsync(action, userId, instituteId, description, metadata = {}, extra = {}) {
  logAudit(action, userId, instituteId, description, metadata, extra).catch(() => {});
}

module.exports = { logAudit, logAuditAsync };
