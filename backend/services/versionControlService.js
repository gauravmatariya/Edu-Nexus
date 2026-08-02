/**
 * services/versionControlService.js — Universal Version Control Engine.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Centralizes all revision control operations for every entity type in EduNexus.
 * Provides snapshot creation, structural diff computation, version history queries,
 * version comparison, and atomic restore operations.
 *
 * All participating models:
 *   SourceDocument, ImportedFile, Module, ActivityRecord,
 *   KnowledgeRecord, GovernancePolicy, ModuleTemplate
 *
 * Usage:
 *   const vc = require('./versionControlService');
 *   await vc.snapshot('SourceDocument', doc, actor, 'AI analysis complete');
 *   const diff = await vc.diff('Module', moduleId, 1, 3);
 *   const history = await vc.history('ActivityRecord', recordId);
 *   await vc.restore('Module', moduleId, 2, actor);
 */
const crypto         = require("crypto");
const RevisionHistory = require("../models/RevisionHistory");
const logger = (() => {
  try { return require("../utils/logger"); }
  catch { return console; }
})();

// ── Deep Diff Engine ──────────────────────────────────────────────────────────
// Simple recursive structural diff — avoids external dependency

/**
 * Compute a structural diff between two objects.
 * Returns an array of DiffEntry objects compatible with RevisionHistory.diff schema.
 *
 * Kinds: N=New, D=Deleted, E=Edited, A=Array-item
 */
function computeDiff(oldObj, newObj, path = "", entries = []) {
  const old_ = oldObj || {};
  const new_ = newObj || {};
  const allKeys = new Set([...Object.keys(old_), ...Object.keys(new_)]);

  for (const key of allKeys) {
    // Skip private mongo fields
    if (key === "_id" || key === "__v") continue;

    const currentPath = path ? `${path}.${key}` : key;
    const oldVal = old_[key];
    const newVal = new_[key];

    if (oldVal === undefined && newVal !== undefined) {
      entries.push({ path: currentPath, kind: "N", lhs: undefined, rhs: newVal, category: _categorize(key) });
    } else if (oldVal !== undefined && newVal === undefined) {
      entries.push({ path: currentPath, kind: "D", lhs: oldVal, rhs: undefined, category: _categorize(key) });
    } else if (Array.isArray(oldVal) && Array.isArray(newVal)) {
      if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        entries.push({ path: currentPath, kind: "A", lhs: oldVal, rhs: newVal, category: _categorize(key) });
      }
    } else if (
      oldVal !== null && newVal !== null &&
      typeof oldVal === "object" && typeof newVal === "object" &&
      !Buffer.isBuffer(oldVal) && !Buffer.isBuffer(newVal)
    ) {
      computeDiff(oldVal, newVal, currentPath, entries);
    } else if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      entries.push({ path: currentPath, kind: "E", lhs: oldVal, rhs: newVal, category: _categorize(key) });
    }
  }

  return entries;
}

function _categorize(key) {
  if (["status", "archivalStatus", "currentVersion", "revisionCount"].includes(key)) return "status";
  if (["institutionalMetadata", "department", "documentCategory", "academicYear",
       "accreditationCycle", "tags"].includes(key)) return "metadata";
  if (["fields", "sheetSection", "fileType", "mimeType"].includes(key)) return "structural";
  return "content";
}

function _summarize(diff) {
  if (!diff || diff.length === 0) return "No changes";
  const byKind = { N: 0, D: 0, E: 0, A: 0 };
  for (const d of diff) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  const parts = [];
  if (byKind.N) parts.push(`${byKind.N} added`);
  if (byKind.D) parts.push(`${byKind.D} removed`);
  if (byKind.E) parts.push(`${byKind.E} modified`);
  if (byKind.A) parts.push(`${byKind.A} array changes`);
  return parts.join(", ");
}

// ── Sanitize snapshot for storage ─────────────────────────────────────────────
// Remove large binary fields before storing in RevisionHistory

function _sanitizeSnapshot(entity) {
  const obj = entity.toObject ? entity.toObject() : { ...entity };
  // Remove binary data to keep revision storage lean
  delete obj.fileData;
  delete obj.binaryData;
  delete obj.rawData; // For ImportedFile — too large
  delete obj.__v;
  return obj;
}

// ── Core API ──────────────────────────────────────────────────────────────────

/**
 * Create a new revision snapshot for an entity.
 *
 * @param {string} entityType — e.g., 'SourceDocument', 'Module'
 * @param {object} entity — Mongoose document or plain object (must have _id)
 * @param {object} actor — { userId, username, role, instituteName }
 * @param {string} reason — Human-readable reason for the change
 * @param {object} [opts] — { changeSource, previousSnapshot, entitySubType }
 * @returns {Promise<object>} — Created RevisionHistory document
 */
async function snapshot(entityType, entity, actor, reason = "", opts = {}) {
  try {
    const entityId = String(entity._id || entity.documentId || entity.moduleId || entity.entityId);
    const currentVersion = entity.currentVersion || entity.version || 1;
    const instituteId = entity.instituteName || entity.instituteId || actor?.instituteName || "";

    // Compute diff if previous snapshot is provided
    const sanitized = _sanitizeSnapshot(entity);
    let diff = [];
    let diffSummary = "Initial version";

    if (opts.previousSnapshot) {
      diff = computeDiff(opts.previousSnapshot, sanitized);
      diffSummary = _summarize(diff);
    }

    const rev = new RevisionHistory({
      entityId,
      entityType,
      entitySubType:  opts.entitySubType || "",
      instituteId,
      version:        currentVersion,
      snapshot:       sanitized,
      diff,
      diffSummary,
      changedFieldCount: diff.length,
      modifiedBy:     actor?.userId || actor?.id || "system",
      modifiedByName: actor?.username || actor?.name || "",
      reason,
      changeSource:   opts.changeSource || "api",
      isRestorePoint: opts.isRestorePoint || false,
    });

    await rev.save();

    logger.info("[VersionControl] Snapshot created", {
      entityType, entityId, version: currentVersion, reason, changes: diff.length,
    });

    return rev;
  } catch (err) {
    // Non-fatal — version control failure must never block the main operation
    logger.warn("[VersionControl] Snapshot failed (non-fatal)", {
      entityType, error: err.message,
    });
    return null;
  }
}

/**
 * Get paginated revision history for an entity.
 *
 * @param {string} entityType
 * @param {string} entityId
 * @param {object} opts — { page, limit, includeSnapshot }
 * @returns {Promise<{ revisions, total, page, pages }>}
 */
async function history(entityType, entityId, opts = {}) {
  const { page = 1, limit = 20, includeSnapshot = false } = opts;
  const skip = (page - 1) * limit;

  const projection = includeSnapshot
    ? {}
    : "-snapshot -diff"; // Exclude heavy fields for list view

  const [revisions, total] = await Promise.all([
    RevisionHistory.find({ entityId: String(entityId), entityType })
      .sort({ version: -1 })
      .skip(skip)
      .limit(limit)
      .select(projection)
      .lean(),
    RevisionHistory.countDocuments({ entityId: String(entityId), entityType }),
  ]);

  return {
    revisions,
    total,
    page,
    pages: Math.ceil(total / limit),
  };
}

/**
 * Compute a field-level diff between two specific versions of an entity.
 *
 * @param {string} entityType
 * @param {string} entityId
 * @param {number} versionA
 * @param {number} versionB
 * @returns {Promise<{ diff, summary, versionA, versionB }>}
 */
async function diff(entityType, entityId, versionA, versionB) {
  const [revA, revB] = await Promise.all([
    RevisionHistory.findOne({ entityId: String(entityId), entityType, version: versionA })
      .select("snapshot version createdAt modifiedBy reason")
      .lean(),
    RevisionHistory.findOne({ entityId: String(entityId), entityType, version: versionB })
      .select("snapshot version createdAt modifiedBy reason")
      .lean(),
  ]);

  if (!revA) throw Object.assign(new Error(`Version ${versionA} not found`), { statusCode: 404 });
  if (!revB) throw Object.assign(new Error(`Version ${versionB} not found`), { statusCode: 404 });

  const diffEntries = computeDiff(revA.snapshot, revB.snapshot);

  return {
    diff: diffEntries,
    summary: _summarize(diffEntries),
    changedFieldCount: diffEntries.length,
    versionA: { version: revA.version, at: revA.createdAt, by: revA.modifiedBy, reason: revA.reason },
    versionB: { version: revB.version, at: revB.createdAt, by: revB.modifiedBy, reason: revB.reason },
  };
}

/**
 * Compare two specific RevisionHistory documents side-by-side.
 *
 * @param {object} revA — RevisionHistory lean object
 * @param {object} revB — RevisionHistory lean object
 * @returns {object} — Side-by-side comparison with diffs highlighted
 */
function compareVersions(revA, revB) {
  const diffEntries = computeDiff(revA.snapshot, revB.snapshot);
  return {
    entityId:   revA.entityId,
    entityType: revA.entityType,
    left: {
      version:   revA.version,
      at:        revA.createdAt,
      by:        revA.modifiedBy,
      reason:    revA.reason,
      snapshot:  revA.snapshot,
    },
    right: {
      version:   revB.version,
      at:        revB.createdAt,
      by:        revB.modifiedBy,
      reason:    revB.reason,
      snapshot:  revB.snapshot,
    },
    diff:    diffEntries,
    summary: _summarize(diffEntries),
  };
}

/**
 * Restore an entity to a previous version.
 *
 * @param {string} entityType
 * @param {string} entityId
 * @param {number} targetVersion
 * @param {object} actor
 * @param {object} EntityModel — Mongoose model to restore into
 * @returns {Promise<object>} — Updated entity document
 */
async function restore(entityType, entityId, targetVersion, actor, EntityModel) {
  const targetRev = await RevisionHistory.findOne({
    entityId: String(entityId),
    entityType,
    version: targetVersion,
  }).lean();

  if (!targetRev) {
    throw Object.assign(
      new Error(`Revision ${targetVersion} not found for ${entityType} ${entityId}`),
      { statusCode: 404 }
    );
  }

  const currentEntity = await EntityModel.findById(entityId);
  if (!currentEntity) {
    throw Object.assign(new Error(`Entity ${entityId} not found`), { statusCode: 404 });
  }

  // Capture current state before restore for audit
  const currentSnapshot = _sanitizeSnapshot(currentEntity);
  const currentVersion = currentEntity.currentVersion || currentEntity.version || 1;

  // Apply restored snapshot fields (excluding system fields)
  const restored = targetRev.snapshot;
  const SKIP_FIELDS = ["_id", "__v", "createdAt", "updatedAt", "currentVersion", "version", "revisionCount"];
  for (const [key, value] of Object.entries(restored)) {
    if (!SKIP_FIELDS.includes(key)) {
      currentEntity[key] = value;
    }
  }

  // Bump version
  if (currentEntity.currentVersion !== undefined) {
    currentEntity.currentVersion = currentVersion + 1;
  }
  if (currentEntity.version !== undefined) {
    currentEntity.version = currentVersion + 1;
  }

  await currentEntity.save();

  // Create a new revision marking this as a restore
  await snapshot(entityType, currentEntity, actor, `Restored to version ${targetVersion}`, {
    changeSource: "restore",
    previousSnapshot: currentSnapshot,
    entitySubType: `restore_from_v${targetVersion}`,
  });

  logger.info("[VersionControl] Entity restored", {
    entityType, entityId, fromVersion: currentVersion, toVersion: targetVersion,
    restoredBy: actor?.userId,
  });

  return currentEntity;
}

/**
 * Verify the hash chain for an entity's revision history.
 * @param {string} entityType
 * @param {string} entityId
 * @returns {Promise<{ valid: boolean, brokenAt: number|null, total: number }>}
 */
async function verifyChain(entityType, entityId) {
  const revisions = await RevisionHistory.find({ entityId: String(entityId), entityType })
    .sort({ version: 1 })
    .select("version hash previousHash entityId entityType snapshot modifiedBy")
    .lean();

  if (revisions.length === 0) return { valid: true, brokenAt: null, total: 0 };

  for (let i = 0; i < revisions.length; i++) {
    const rev = revisions[i];
    const expectedPrevHash = i === 0 ? "GENESIS" : revisions[i - 1].hash;

    if (rev.previousHash !== expectedPrevHash) {
      return { valid: false, brokenAt: rev.version, total: revisions.length };
    }

    // Recompute hash
    const content = [
      rev.entityId,
      rev.entityType,
      String(rev.version),
      JSON.stringify(rev.snapshot),
      rev.modifiedBy,
      rev.previousHash,
    ].join("|");

    const computed = crypto.createHash("sha256").update(content).digest("hex");
    if (computed !== rev.hash) {
      return { valid: false, brokenAt: rev.version, total: revisions.length, tamperDetected: true };
    }
  }

  return { valid: true, brokenAt: null, total: revisions.length };
}

module.exports = {
  snapshot,
  history,
  diff,
  compareVersions,
  restore,
  verifyChain,
  computeDiff,   // exported for testing
};
