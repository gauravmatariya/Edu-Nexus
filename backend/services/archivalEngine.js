/**
 * services/archivalEngine.js — Intelligent Institutional Archival Manager.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Manages the complete archival lifecycle for institutional documents:
 *   ACTIVE → ARCHIVED → PURGED
 *
 * Features:
 *   - Retention policy evaluation (automated + manual)
 *   - Archival package sealing (immutable, checksummed)
 *   - Restore from archive
 *   - Pre-purge safety net (always creates ArchivalPackage before deleting)
 *   - Nightly cron job registration
 *   - Governance policy integration
 *
 * Usage:
 *   const archival = require('./archivalEngine');
 *   await archival.archiveDocument('doc-uuid', actor, 'Retention period expired');
 *   await archival.restoreDocument('pkg-uuid', actor);
 *   archival.scheduleCron(); // Call once at server startup
 */
const crypto          = require("crypto");
const cron            = require("node-cron");
const SourceDocument  = require("../models/SourceDocument");
const ImportedFile    = require("../models/ImportedFile");
const ArchivalPackage = require("../models/ArchivalPackage");
const RevisionHistory = require("../models/RevisionHistory");
const AuditLog        = require("../models/AuditLog");
const { logAuditAsync } = require("./auditService");
const logger = (() => {
  try { return require("../utils/logger"); }
  catch { return console; }
})();

// ── Core Archive Operation ────────────────────────────────────────────────────

/**
 * Archive a SourceDocument or ImportedFile.
 *
 * @param {string} entityId — documentId (SourceDocument) or _id (ImportedFile)
 * @param {string} entityType — 'SourceDocument' | 'ImportedFile'
 * @param {object} actor — { userId, username, role, instituteName }
 * @param {string} reason
 * @param {object} [opts] — { archivalType, policyId, scheduleDate }
 * @returns {Promise<ArchivalPackage>}
 */
async function archiveDocument(entityId, entityType = "SourceDocument", actor = {}, reason = "", opts = {}) {
  let entity;

  if (entityType === "SourceDocument") {
    entity = await SourceDocument.findOne({ $or: [{ documentId: entityId }, { _id: entityId }] });
  } else {
    entity = await ImportedFile.findById(entityId);
  }

  if (!entity) {
    throw Object.assign(new Error(`Entity ${entityId} not found`), { statusCode: 404 });
  }

  if (entity.archivalStatus === "ARCHIVED" || entity.status === "ARCHIVED") {
    throw Object.assign(new Error(`Entity ${entityId} is already archived`), { statusCode: 409 });
  }

  const entityVersion = entity.currentVersion || entity.version || 1;
  const snapshot = entity.toObject ? entity.toObject() : { ...entity };

  // Capture linked revision IDs for the package
  const linkedRevisions = await RevisionHistory.find({
    entityId: String(entity._id),
    entityType,
  }).select("_id").lean();

  // Capture recent audit logs
  const linkedAuditLogs = await AuditLog.find({
    $or: [
      { "metadata.documentId": entityId },
      { "metadata.entityId": String(entity._id) },
    ],
  }).sort({ createdAt: -1 }).limit(100).select("_id").lean();

  // Build checksum
  const content = [
    String(entity._id),
    entityType,
    String(entityVersion),
    JSON.stringify(snapshot),
  ].join("|");
  const checksumSHA256 = crypto.createHash("sha256").update(content).digest("hex");

  // Determine if binary should be included
  let binaryData = null, binaryMimeType = "", binarySizeBytes = 0, binaryStored = false;
  if (entityType === "SourceDocument" && entity.fileData && entity.fileData.length > 0) {
    binaryData      = entity.fileData;
    binaryMimeType  = entity.mimeType || "application/octet-stream";
    binarySizeBytes = entity.fileData.length;
    binaryStored    = true;
  }

  // Create archival package
  const pkg = await ArchivalPackage.create({
    instituteId:        entity.instituteName || actor.instituteName || "",
    entityType,
    entityId:           String(entity._id),
    entityVersion,
    archivalReason:     reason,
    archivalType:       opts.archivalType || "MANUAL",
    governancePolicyId: opts.policyId || null,
    status:             "SEALED",
    entitySnapshot:     snapshot,
    capturedRevisionIds: linkedRevisions.map(r => String(r._id)),
    capturedAuditLogIds: linkedAuditLogs.map(r => String(r._id)),
    binaryData,
    binaryMimeType,
    binarySizeBytes,
    binaryStored,
    checksumSHA256,
    sealedAt:           new Date(),
    createdBy:          actor.userId || "system",
    createdByName:      actor.username || "",
    manifest: [
      { key: "entity_snapshot",   description: "Full entity JSON snapshot", contentType: "application/json" },
      { key: "revision_history",  description: `${linkedRevisions.length} revision(s) captured` },
      { key: "audit_trail",       description: `${linkedAuditLogs.length} audit event(s) captured` },
      ...(binaryStored ? [{ key: "binary_data", description: `Original binary (${binarySizeBytes} bytes)`, contentType: binaryMimeType, sizeBytes: binarySizeBytes }] : []),
    ],
  });

  // Transition entity to ARCHIVED
  const archiveUpdate = {
    archivalStatus: "ARCHIVED",
    "lifecycle.archivedAt": new Date(),
    "lifecycle.archivalReason": reason,
    "lifecycle.archivalPackageId": pkg.packageId,
    "storagePolicy.storageTier": "ARCHIVED",
  };

  if (entityType === "SourceDocument") {
    archiveUpdate.status = "ARCHIVED";
    await SourceDocument.findByIdAndUpdate(entity._id, archiveUpdate);
  } else {
    await ImportedFile.findByIdAndUpdate(entity._id, archiveUpdate);
  }

  // Audit log
  logAuditAsync("archival_completed", actor.userId, actor.instituteName || entity.instituteName,
    `${entityType} archived: ${entity.originalName || entity.fileName}`,
    {
      entityId:    String(entity._id),
      entityType,
      packageId:   pkg.packageId,
      reason,
      originalName: entity.originalName || entity.fileName,
    }
  );

  logger.info("[ArchivalEngine] Entity archived", {
    entityType, entityId: String(entity._id), packageId: pkg.packageId, reason,
  });

  return pkg;
}

// ── Restore Operation ─────────────────────────────────────────────────────────

/**
 * Restore an entity from an archival package.
 *
 * @param {string} packageId — ArchivalPackage.packageId
 * @param {object} actor
 * @returns {Promise<{ entity, package }>}
 */
async function restoreDocument(packageId, actor = {}) {
  const pkg = await ArchivalPackage.findOne({ packageId });
  if (!pkg) {
    throw Object.assign(new Error(`Archival package ${packageId} not found`), { statusCode: 404 });
  }

  if (pkg.status !== "SEALED") {
    throw Object.assign(new Error(`Package ${packageId} is not in SEALED state`), { statusCode: 409 });
  }

  // Verify package integrity before restore
  const integrity = pkg.verifyIntegrity();
  if (!integrity.valid) {
    logger.warn("[ArchivalEngine] Package integrity check failed on restore attempt", {
      packageId, stored: integrity.stored?.slice(0, 8), computed: integrity.computed?.slice(0, 8),
    });
    // Continue with restore but log the discrepancy
  }

  const { entityType, entityId, entitySnapshot } = pkg;

  let entity;
  if (entityType === "SourceDocument") {
    entity = await SourceDocument.findById(entityId);
    if (!entity) {
      // Entity was fully deleted — recreate from snapshot
      entity = new SourceDocument(entitySnapshot);
      entity._id = entityId;
    }
    entity.archivalStatus    = "ACTIVE";
    entity.status            = "ARCHIVED" === entity.status ? "MODULES_GENERATED" : entity.status;
    entity["lifecycle.archivedAt"]   = null;
    entity["storagePolicy.storageTier"] = "HOT";
    // Restore binary if available
    if (pkg.binaryStored && pkg.binaryData) {
      entity.fileData = pkg.binaryData;
      entity.fileDataCleared = false;
    }
    await entity.save();
  } else {
    entity = await ImportedFile.findById(entityId);
    if (!entity) {
      entity = new ImportedFile(entitySnapshot);
      entity._id = entityId;
    }
    entity.archivalStatus = "ACTIVE";
    await entity.save();
  }

  // Mark package as unsealed
  await ArchivalPackage.findByIdAndUpdate(pkg._id, {
    status:      "UNSEALED",
    unsealedAt:  new Date(),
    unsealedBy:  actor.userId || "system",
  });

  logAuditAsync("archival_restored", actor.userId, actor.instituteName,
    `${entityType} restored from archive: ${entity.originalName || entity.fileName}`,
    { entityId, entityType, packageId, integrityValid: integrity.valid }
  );

  logger.info("[ArchivalEngine] Entity restored", { entityType, entityId, packageId });

  return { entity, package: pkg };
}

// ── Retention Evaluation ──────────────────────────────────────────────────────

/**
 * Evaluate retention policies and archive/flag overdue documents.
 *
 * @param {string} [instituteId] — Scope to institute, or null for all
 * @returns {Promise<{ processed, archived, errors }>}
 */
async function evaluateRetention(instituteId = null) {
  const now = new Date();
  const query = {
    archivalStatus: "ACTIVE",
    "lifecycle.retentionDate": { $lte: now, $ne: null },
  };
  if (instituteId) query.instituteName = instituteId;

  const overdueDocs = await SourceDocument.find(query)
    .select("_id documentId originalName instituteName lifecycle storagePolicy")
    .limit(100)
    .lean();

  let archived = 0, errors = 0;

  for (const doc of overdueDocs) {
    try {
      await archiveDocument(
        doc.documentId || String(doc._id),
        "SourceDocument",
        { userId: "system", username: "Automated Retention", instituteName: doc.instituteName },
        `Automated archival: retention date ${doc.lifecycle?.retentionDate?.toISOString()} expired`,
        { archivalType: "POLICY" }
      );
      archived++;
    } catch (err) {
      logger.warn("[ArchivalEngine] Retention archival failed:", {
        documentId: doc.documentId, error: err.message,
      });
      errors++;
    }
  }

  // Same for ImportedFile
  const importedQuery = {
    archivalStatus: "ACTIVE",
    "lifecycle.retentionDate": { $lte: now, $ne: null },
  };
  if (instituteId) importedQuery.instituteName = instituteId;

  const overdueImported = await ImportedFile.find(importedQuery)
    .select("_id originalName instituteName lifecycle")
    .limit(100)
    .lean();

  for (const doc of overdueImported) {
    try {
      await archiveDocument(
        String(doc._id),
        "ImportedFile",
        { userId: "system", username: "Automated Retention", instituteName: doc.instituteName },
        "Automated archival: retention period expired",
        { archivalType: "POLICY" }
      );
      archived++;
    } catch (err) {
      errors++;
    }
  }

  logger.info("[ArchivalEngine] Retention evaluation complete", {
    processed: overdueDocs.length + overdueImported.length, archived, errors,
  });

  return { processed: overdueDocs.length + overdueImported.length, archived, errors };
}

// ── Schedule Future Archival ──────────────────────────────────────────────────

/**
 * Set a future archival date on a document.
 *
 * @param {string} documentId
 * @param {Date} archivalDate
 * @param {object} actor
 */
async function scheduleArchival(documentId, archivalDate, actor = {}) {
  const doc = await SourceDocument.findOne({
    $or: [{ documentId }, { _id: documentId }],
  });
  if (!doc) throw Object.assign(new Error(`Document ${documentId} not found`), { statusCode: 404 });

  doc.lifecycle = doc.lifecycle || {};
  doc.lifecycle.scheduledArchivalAt = new Date(archivalDate);
  doc.lifecycle.retentionDate = new Date(archivalDate); // used by evaluateRetention
  await doc.save();

  logAuditAsync("archival_scheduled", actor.userId, actor.instituteName || doc.instituteName,
    `Archival scheduled for ${archivalDate.toISOString()}`,
    { documentId, scheduledFor: archivalDate.toISOString() }
  );

  return doc;
}

// ── List Archival Packages ────────────────────────────────────────────────────

async function listPackages(instituteId, opts = {}) {
  const { page = 1, limit = 20, entityType, status } = opts;
  const query = { instituteId };
  if (entityType) query.entityType = entityType;
  if (status)     query.status     = status;

  const skip = (page - 1) * limit;
  const [packages, total] = await Promise.all([
    ArchivalPackage.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select("-binaryData -entitySnapshot") // Exclude large fields for list
      .lean(),
    ArchivalPackage.countDocuments(query),
  ]);

  return { packages, total, page, pages: Math.ceil(total / limit) };
}

// ── Retention Report ──────────────────────────────────────────────────────────

async function getRetentionReport(instituteId) {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days

  const [overdue, approaching, totalActive, totalArchived] = await Promise.all([
    SourceDocument.countDocuments({
      instituteName: instituteId,
      archivalStatus: "ACTIVE",
      "lifecycle.retentionDate": { $lte: now, $ne: null },
    }),
    SourceDocument.countDocuments({
      instituteName: instituteId,
      archivalStatus: "ACTIVE",
      "lifecycle.retentionDate": { $gt: now, $lte: soon },
    }),
    SourceDocument.countDocuments({ instituteName: instituteId, archivalStatus: "ACTIVE" }),
    SourceDocument.countDocuments({ instituteName: instituteId, archivalStatus: "ARCHIVED" }),
  ]);

  const approachingDocs = await SourceDocument.find({
    instituteName: instituteId,
    archivalStatus: "ACTIVE",
    "lifecycle.retentionDate": { $gt: now, $lte: soon },
  })
    .select("documentId originalName lifecycle.retentionDate institutionalMetadata.documentCategory")
    .sort({ "lifecycle.retentionDate": 1 })
    .limit(20)
    .lean();

  return { overdue, approaching, totalActive, totalArchived, approachingDocs };
}

// ── Nightly Cron Scheduler ────────────────────────────────────────────────────

let _cronJob = null;

/**
 * Register nightly archival cron job.
 * Runs at 02:00 AM server time.
 * Safe to call multiple times — will not register duplicate jobs.
 */
function scheduleCron() {
  if (_cronJob) return; // Already registered

  _cronJob = cron.schedule("0 2 * * *", async () => {
    logger.info("[ArchivalEngine] Nightly retention evaluation started");
    try {
      const result = await evaluateRetention(null); // All institutes
      logger.info("[ArchivalEngine] Nightly retention evaluation complete", result);
    } catch (err) {
      logger.error("[ArchivalEngine] Nightly cron failed:", { error: err.message });
    }
  });

  logger.info("[ArchivalEngine] Nightly archival cron registered (02:00 AM)");
}

module.exports = {
  archiveDocument,
  restoreDocument,
  evaluateRetention,
  scheduleArchival,
  listPackages,
  getRetentionReport,
  scheduleCron,
};
