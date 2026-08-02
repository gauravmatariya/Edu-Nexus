/**
 * services/auditService.js — Enterprise Audit Logging Service.
 *
 * Phase: Enterprise Document Lifecycle Management — Extended.
 *
 * Extended with:
 *   - logAuditWithTrace(): enriched logging with traceId, sessionId, HTTP context
 *   - verifyChain(): audit log SHA-256 chain integrity verification
 *   - exportAuditTrail(): export audit events as structured JSON or summary
 *
 * Original API fully preserved for backward compatibility.
 *
 * Usage:
 *   const { logAudit, logAuditAsync, logAuditWithTrace } = require('../services/auditService');
 *   await logAuditWithTrace('document_exported', req, 'Exported 3 modules', { exportId });
 */
const crypto   = require("crypto");
const AuditLog = require("../models/AuditLog");

// ── Original API (unchanged) ──────────────────────────────────────────────────

/**
 * Log an audit entry.
 *
 * @param {string} action
 * @param {string} userId
 * @param {string} instituteId
 * @param {string} description
 * @param {Object} [metadata]
 * @param {Object} [extra] — { username, role, ipAddress, success, durationMs }
 */
async function logAudit(action, userId, instituteId, description, metadata = {}, extra = {}) {
  try {
    await AuditLog.create({
      action,
      userId:      userId || "system",
      instituteId: instituteId || "",
      description,
      metadata,
      username:    extra.username   || "",
      role:        extra.role       || "",
      ipAddress:   extra.ipAddress  || "",
      traceId:     extra.traceId    || "",
      sessionId:   extra.sessionId  || "",
      method:      extra.method     || "",
      path:        extra.path       || "",
      userAgent:   extra.userAgent  || "",
      success:     extra.success !== undefined ? extra.success : true,
      durationMs:  extra.durationMs || 0,
    });
  } catch (err) {
    console.error("[AuditService] Failed to log audit:", err.message);
  }
}

/**
 * Fire-and-forget audit log — does not await.
 */
function logAuditAsync(action, userId, instituteId, description, metadata = {}, extra = {}) {
  logAudit(action, userId, instituteId, description, metadata, extra).catch(() => {});
}

// ── Extended API ──────────────────────────────────────────────────────────────

/**
 * Enriched audit logging with full HTTP context from request object.
 *
 * @param {string} action
 * @param {object} req — Express request (provides user, traceId, IP, etc.)
 * @param {string} description
 * @param {object} [metadata]
 * @param {object} [opts] — { success, durationMs }
 * @returns {Promise<void>}
 */
async function logAuditWithTrace(action, req, description, metadata = {}, opts = {}) {
  const user = req?.user || {};
  return logAudit(
    action,
    user.userId || user._id || "system",
    user.instituteName || user.instituteId || "",
    description,
    metadata,
    {
      username:  user.username || user.name || "",
      role:      user.role || "",
      ipAddress: req?.ip || req?.connection?.remoteAddress || "",
      traceId:   req?.traceId || req?.headers?.["x-trace-id"] || "",
      sessionId: req?.sessionId || "",
      method:    req?.method || "",
      path:      req?.originalUrl || req?.path || "",
      userAgent: req?.headers?.["user-agent"] || "",
      success:   opts.success !== undefined ? opts.success : true,
      durationMs:opts.durationMs || 0,
    }
  );
}

/**
 * Fire-and-forget variant of logAuditWithTrace.
 */
function logAuditWithTraceAsync(action, req, description, metadata = {}, opts = {}) {
  logAuditWithTrace(action, req, description, metadata, opts).catch(() => {});
}

// ── Chain Integrity Verification ──────────────────────────────────────────────

/**
 * Verify the SHA-256 chain integrity of the AuditLog for an institute.
 *
 * Each AuditLog record hashes its content + previous record's hash.
 * A broken chain indicates tampering.
 *
 * @param {string} [instituteId] — Scope to institute (null = global)
 * @param {object} [opts] — { startDate, endDate, limit }
 * @returns {Promise<{ valid: boolean, total: number, brokenAt: string|null, message: string }>}
 */
async function verifyChain(instituteId = null, opts = {}) {
  const { startDate, endDate, limit = 10000 } = opts;

  const query = {};
  if (instituteId) query.instituteId = instituteId;
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate)   query.createdAt.$lte = new Date(endDate);
  }

  const logs = await AuditLog.find(query)
    .sort({ createdAt: 1 })
    .select("_id userId action description metadata previousHash hash createdAt")
    .limit(limit)
    .lean();

  if (logs.length === 0) {
    return { valid: true, total: 0, brokenAt: null, message: "No audit logs in range" };
  }

  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];

    // Verify previous hash link
    if (i > 0 && log.previousHash !== logs[i - 1].hash) {
      return {
        valid: false,
        total: logs.length,
        brokenAt: String(log._id),
        message: `Chain broken at log #${i + 1} (${log.action} at ${log.createdAt?.toISOString()})`,
        tamperType: "broken_link",
      };
    }

    // Recompute this log's hash
    const content = [
      log.userId,
      log.action,
      log.description,
      JSON.stringify(log.metadata || {}),
      log.previousHash,
    ].join("|");

    const computed = crypto.createHash("sha256").update(content).digest("hex");
    if (computed !== log.hash) {
      return {
        valid: false,
        total: logs.length,
        brokenAt: String(log._id),
        message: `Hash mismatch at log #${i + 1} (${log.action}) — content may have been modified`,
        tamperType: "hash_mismatch",
      };
    }
  }

  return {
    valid: true,
    total: logs.length,
    brokenAt: null,
    message: `Chain verified: ${logs.length} records intact`,
  };
}

// ── Audit Trail Export ────────────────────────────────────────────────────────

/**
 * Export audit trail as structured JSON for compliance reports.
 *
 * @param {string} instituteId
 * @param {object} filters — { action, userId, startDate, endDate, success }
 * @param {object} opts — { limit, includeMetadata }
 * @returns {Promise<{ events, total, exportedAt, instituteId, chainValid }>}
 */
async function exportAuditTrail(instituteId, filters = {}, opts = {}) {
  const { limit = 5000, includeMetadata = false } = opts;
  const { action, userId, startDate, endDate, success } = filters;

  const query = {};
  if (instituteId)  query.instituteId = instituteId;
  if (action)       query.action      = action;
  if (userId)       query.userId      = userId;
  if (success !== undefined) query.success = success;
  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate)   query.createdAt.$lte = new Date(endDate);
  }

  const projection = includeMetadata
    ? "userId username role action description metadata success durationMs traceId createdAt hash"
    : "userId username role action description success createdAt hash";

  const [events, total] = await Promise.all([
    AuditLog.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .select(projection)
      .lean(),
    AuditLog.countDocuments(query),
  ]);

  // Run a quick chain verification on the exported window
  let chainValid = null;
  try {
    const chainResult = await verifyChain(instituteId, { startDate, endDate });
    chainValid = chainResult.valid;
  } catch {
    chainValid = null;
  }

  return {
    events,
    total,
    returned: events.length,
    exportedAt: new Date().toISOString(),
    instituteId: instituteId || "global",
    chainValid,
    filters: { action, userId, startDate, endDate },
  };
}

module.exports = {
  // Original API
  logAudit,
  logAuditAsync,
  // Extended API
  logAuditWithTrace,
  logAuditWithTraceAsync,
  verifyChain,
  exportAuditTrail,
};
