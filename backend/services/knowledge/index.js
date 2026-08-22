/**
 * services/knowledge/index.js — Knowledge Engine.
 *
 * Core service that transforms flat form submissions into structured,
 * versioned, searchable knowledge. Called by routes/records.js on
 * every save and delete operation.
 *
 * Responsibilities:
 *  - Decompose form fields into individual KnowledgeRecords
 *  - Deduplicate: update version instead of creating duplicates
 *  - Standardize field names via FieldMapping
 *  - Archive instead of delete (soft delete)
 *  - Build unified profiles from all active knowledge
 *  - Produce audit trail for every mutation
 */

const KnowledgeRecord = require("../../models/KnowledgeRecord");
const KnowledgeAudit  = require("../../models/KnowledgeAudit");
const { FieldMapping } = require("../../models/FieldMapping");

// ── In-memory field mapping cache (refreshed every 5 minutes) ───────────
let _mappingCache = null;
let _mappingCacheTime = 0;
const MAPPING_CACHE_TTL = 5 * 60 * 1000; // 5 min

async function getMappings() {
  const now = Date.now();
  if (_mappingCache && now - _mappingCacheTime < MAPPING_CACHE_TTL) {
    return _mappingCache;
  }
  const mappings = await FieldMapping.find({}).lean();
  _mappingCache = mappings;
  _mappingCacheTime = now;
  return mappings;
}

/**
 * Resolve a field label/name to its standardKey.
 * Falls back to a slug of the label if no mapping is found.
 */
async function standardizeFieldName(fieldLabel, fieldName) {
  const mappings = await getMappings();
  const normalized = (fieldLabel || fieldName || "").toLowerCase().trim();

  for (const m of mappings) {
    if (m.standardKey === normalized) return m.standardKey;
    if (m.originalNames.some((n) => n.toLowerCase() === normalized)) {
      return m.standardKey;
    }
  }

  // Fallback: create a slug from the field name
  return (fieldName || fieldLabel || "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/(^_|_$)/g, "")
    .substring(0, 60);
}

/**
 * Extract the client IP from the request.
 */
function getIp(req) {
  if (!req) return "";
  return (
    req.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.connection?.remoteAddress ||
    req.ip ||
    ""
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// ingestRecord — called after POST /save-data
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Decomposes a saved ActivityRecord into individual KnowledgeRecords.
 *
 * @param {Object} params
 * @param {string} params.recordId      ActivityRecord._id
 * @param {string} params.userId        userUUID
 * @param {string} params.moduleId      module name / ID
 * @param {string} params.instituteId   institute name
 * @param {string} params.department    user department
 * @param {Object} params.formFields    the saved key→value map
 * @param {Array}  params.moduleFields  field definitions from the module
 * @param {string} params.username      who performed the action
 * @param {Object} req                  Express request (for IP + role)
 */
async function ingestRecord({
  recordId,
  userId,
  moduleId,
  instituteId,
  department,
  formFields,
  moduleFields,
  username,
}, req) {
  if (!formFields || typeof formFields !== "object") return;
  if (!instituteId) return; // Cannot store without institute isolation

  const ip = getIp(req);
  const role = req?.user?.role || "";

  // Build a map from field name → field definition for label/type lookups
  const fieldDefMap = {};
  if (Array.isArray(moduleFields)) {
    for (const f of moduleFields) {
      fieldDefMap[f.name] = f;
    }
  }

  const auditBatch = [];

  for (const [fieldName, rawValue] of Object.entries(formFields)) {
    // Skip empty / null values
    const value = rawValue !== null && rawValue !== undefined ? String(rawValue).trim() : "";
    if (value === "") continue;

    const fieldDef = fieldDefMap[fieldName] || {};
    const fieldLabel = fieldDef.label || fieldName;
    const fieldType = fieldDef.type || "text";
    const standardKey = await standardizeFieldName(fieldLabel, fieldName);

    // ── Deduplication: find existing active record ───────────────────
    const existing = await KnowledgeRecord.findOne({
      instituteId,
      userId,
      moduleId,
      recordId: String(recordId),
      fieldName,
      status: "active",
    }).lean();

    if (existing) {
      // Same value? Increment occurrence counter (dedup — don't create a new record)
      if (String(existing.value).trim() === value) {
        await KnowledgeRecord.updateOne(
          { _id: existing._id },
          { $inc: { occurrenceCount: 1 }, $set: { lastSuccessfulUse: new Date() } }
        );
        continue;
      }

      // Archive the old version
      await KnowledgeRecord.updateOne(
        { _id: existing._id },
        { $set: { status: "archived", updatedBy: username } }
      );

      auditBatch.push({
        knowledgeRecordId: existing._id,
        action: "archive",
        fieldName,
        oldValue: existing.value,
        newValue: null,
        version: existing.version,
        performedBy: userId,
        username,
        role,
        ipAddress: ip,
        instituteId,
        moduleId,
        reason: "Superseded by new version",
      });

      // Create new version
      const newRecord = await KnowledgeRecord.create({
        instituteId,
        department,
        userId,
        moduleId,
        recordId: String(recordId),
        fieldName,
        fieldLabel,
        fieldType,
        standardKey,
        value,
        version: existing.version + 1,
        status: "active",
        confidence: 1.0,
        dataSource: "manual",
        createdBy: username,
        updatedBy: username,
        originalModule: moduleId,
        originalForm: String(recordId),
      });

      auditBatch.push({
        knowledgeRecordId: newRecord._id,
        action: "update",
        fieldName,
        oldValue: existing.value,
        newValue: value,
        version: newRecord.version,
        performedBy: userId,
        username,
        role,
        ipAddress: ip,
        instituteId,
        moduleId,
        reason: "Form data updated",
      });
    } else {
      // ── New knowledge entry ───────────────────────────────────────
      const newRecord = await KnowledgeRecord.create({
        instituteId,
        department,
        userId,
        moduleId,
        recordId: String(recordId),
        fieldName,
        fieldLabel,
        fieldType,
        standardKey,
        value,
        version: 1,
        status: "active",
        confidence: 1.0,
        dataSource: "manual",
        createdBy: username,
        updatedBy: username,
        originalModule: moduleId,
        originalForm: String(recordId),
      });

      auditBatch.push({
        knowledgeRecordId: newRecord._id,
        action: "create",
        fieldName,
        oldValue: null,
        newValue: value,
        version: 1,
        performedBy: userId,
        username,
        role,
        ipAddress: ip,
        instituteId,
        moduleId,
        reason: "New form submission",
      });
    }
  }

  // Bulk-insert audit entries
  if (auditBatch.length > 0) {
    await KnowledgeAudit.insertMany(auditBatch);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// archiveRecord — called on DELETE /data/:id (soft delete)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Archives all active KnowledgeRecords for a given ActivityRecord.
 *
 * @param {Object} params
 * @param {string} params.recordId     ActivityRecord._id or moduleName
 * @param {string} params.userId       userUUID
 * @param {string} params.instituteId  institute name
 * @param {string} params.username     who performed the action
 * @param {string} params.moduleId     optional module filter
 * @param {Object} req                 Express request
 */
async function archiveRecord({ recordId, userId, instituteId, username, moduleId, archiveSource }, req) {
  const ip = getIp(req);
  const role = req?.user?.role || "";

  const filter = { userId, status: "active" };
  if (instituteId) filter.instituteId = instituteId;

  // If recordId looks like a MongoDB ObjectId, filter by recordId field
  // Otherwise, it's a moduleName — filter by moduleId
  if (/^[0-9a-fA-F]{24}$/.test(recordId)) {
    filter.recordId = recordId;
  } else if (moduleId) {
    filter.moduleId = moduleId;
  } else {
    filter.moduleId = recordId;
  }

  const records = await KnowledgeRecord.find(filter).lean();
  if (records.length === 0) return;

  // Archive all matching records, tagging the source for future retrieval
  const ids = records.map((r) => r._id);
  await KnowledgeRecord.updateMany(
    { _id: { $in: ids } },
    { $set: { status: "archived", updatedBy: username, archiveSource: archiveSource || "manual" } }
  );

  // Audit
  const auditBatch = records.map((r) => ({
    knowledgeRecordId: r._id,
    action: "archive",
    fieldName: r.fieldName,
    oldValue: r.value,
    newValue: null,
    version: r.version,
    performedBy: userId,
    username,
    role,
    ipAddress: ip,
    instituteId: r.instituteId,
    moduleId: r.moduleId,
    reason: archiveSource === "bin" ? "Record moved to Recycle Bin" : "Record deleted by user",
  }));

  if (auditBatch.length > 0) {
    await KnowledgeAudit.insertMany(auditBatch);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// buildProfile — aggregates all active knowledge into a master profile
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Builds a unified profile for a user within an institute.
 *
 * @param {string} userId       userUUID
 * @param {string} instituteId  institute name
 * @returns {Object} profile    { standardKey: { value, fieldLabel, moduleId, version, updatedAt } }
 */
async function buildProfile(userId, instituteId) {
  const records = await KnowledgeRecord.find({
    userId,
    instituteId,
    status: "active",
  })
    .sort({ version: -1, updatedAt: -1 })
    .lean();

  const profile = {};

  for (const r of records) {
    const key = r.standardKey || r.fieldName;

    // Keep the highest-version / most-recent value for each key
    if (!profile[key]) {
      profile[key] = {
        value: r.value,
        fieldLabel: r.fieldLabel,
        fieldName: r.fieldName,
        fieldType: r.fieldType,
        moduleId: r.moduleId,
        version: r.version,
        confidence: r.confidence,
        dataSource: r.dataSource,
        updatedAt: r.updatedAt,
      };
    }
  }

  return profile;
}

// ═══════════════════════════════════════════════════════════════════════════
// Search helpers
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Search knowledge records by multiple criteria.
 */
async function searchKnowledge({ instituteId, query, field, department, moduleId, userId, limit = 50 }) {
  const filter = { status: "active" };
  if (instituteId) filter.instituteId = instituteId;
  if (department) filter.department = department;
  if (moduleId) filter.moduleId = moduleId;
  if (userId) filter.userId = userId;
  if (field) filter.standardKey = field;

  let results;
  if (query) {
    // Use text search when a query string is provided
    filter.$text = { $search: query };
    results = await KnowledgeRecord.find(filter, { score: { $meta: "textScore" } })
      .sort({ score: { $meta: "textScore" } })
      .limit(limit)
      .lean();
  } else {
    results = await KnowledgeRecord.find(filter)
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean();
  }

  return results;
}

/**
 * Search archived/BIN knowledge records for historical Auto-Fill lookups.
 * Returns records from the BIN (archiveSource='bin') and manually archived ones,
 * scoped to the institute for RBAC compliance.
 *
 * Results are ranked by version (highest first) so the most recent data is used.
 */
async function searchArchivedKnowledge({ instituteId, userId, standardKey, field, limit = 20 }) {
  const filter = { status: "archived" };
  if (instituteId) filter.instituteId = instituteId;
  if (userId) filter.userId = userId;
  if (standardKey) filter.standardKey = standardKey;
  if (field && !standardKey) {
    filter.$or = [
      { standardKey: field },
      { fieldName: { $regex: field, $options: "i" } },
    ];
  }

  return KnowledgeRecord.find(filter)
    .sort({ version: -1, updatedAt: -1 })
    .limit(limit)
    .lean();
}

/**
 * Confirm a field mapping from Auto-Fill approval:
 *  - Increments successCount on the KnowledgeRecord
 *  - Adds the confirmed alias to the FieldMapping.originalNames (dedup)
 *  - Creates a KnowledgeAudit entry
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.instituteId
 * @param {string} params.standardKey      canonical key (e.g. "employee_id")
 * @param {string} params.confirmedAlias   the alias that was confirmed (e.g. "Emp. ID")
 * @param {any}    params.confirmedValue   the confirmed value
 * @param {string} params.username
 * @param {Object} req
 */
async function confirmMapping({ userId, instituteId, standardKey, confirmedAlias, confirmedValue, username }, req) {
  const ip = getIp(req);
  const role = req?.user?.role || "";

  // 1. Find the active KnowledgeRecord for this user+institute+standardKey
  const rec = await KnowledgeRecord.findOne({
    userId,
    instituteId,
    standardKey,
    status: "active",
  }).sort({ version: -1 }).lean();

  // 2. Increment successCount
  if (rec) {
    await KnowledgeRecord.updateOne(
      { _id: rec._id },
      { $inc: { successCount: 1 }, $set: { lastSuccessfulUse: new Date() } }
    );
  }

  // 3. Update FieldMapping to include confirmed alias (if new)
  if (confirmedAlias && standardKey) {
    await FieldMapping.updateOne(
      { standardKey },
      { $addToSet: { originalNames: confirmedAlias.toLowerCase().trim() } },
      { upsert: false }
    );
    // Invalidate the in-memory mapping cache so next call picks it up
    _mappingCache = null;
    _mappingCacheTime = 0;
  }

  // 4. Audit
  await KnowledgeAudit.create({
    knowledgeRecordId: rec?._id || null,
    action: "confirm_mapping",
    fieldName: standardKey,
    oldValue: null,
    newValue: confirmedValue !== undefined ? String(confirmedValue) : null,
    version: rec?.version || 1,
    performedBy: userId,
    username,
    role,
    ipAddress: ip,
    instituteId,
    moduleId: rec?.moduleId || "",
    reason: `Auto-Fill mapping confirmed: alias '${confirmedAlias}' → '${standardKey}'`,
  });
}

/**
 * Get full version history for a specific field.
 */
async function getFieldHistory({ instituteId, userId, moduleId, fieldName }) {
  return KnowledgeRecord.find({
    instituteId,
    userId,
    moduleId,
    fieldName,
  })
    .sort({ version: -1 })
    .lean();
}

/**
 * Get audit trail for a knowledge record.
 */
async function getAuditTrail(knowledgeRecordId) {
  return KnowledgeAudit.find({ knowledgeRecordId })
    .sort({ createdAt: -1 })
    .lean();
}

/**
 * Find all people (distinct users) in an institute.
 */
async function findPeople(instituteId, { department, query, limit = 100 } = {}) {
  const match = { instituteId, status: "active" };
  if (department) match.department = department;

  // If there's a search query, filter by person_name or email standard keys
  if (query) {
    match.$or = [
      { standardKey: "person_name", value: { $regex: query, $options: "i" } },
      { standardKey: "email", value: { $regex: query, $options: "i" } },
      { standardKey: "employee_id", value: { $regex: query, $options: "i" } },
    ];
  }

  const pipeline = [
    { $match: match },
    { $group: {
      _id: "$userId",
      department: { $first: "$department" },
      fields: { $push: { key: "$standardKey", value: "$value", label: "$fieldLabel" } },
      recordCount: { $sum: 1 },
      lastUpdated: { $max: "$updatedAt" },
    }},
    { $sort: { lastUpdated: -1 } },
    { $limit: limit },
  ];

  return KnowledgeRecord.aggregate(pipeline);
}

module.exports = {
  ingestRecord,
  archiveRecord,
  buildProfile,
  searchKnowledge,
  searchArchivedKnowledge,
  confirmMapping,
  getFieldHistory,
  getAuditTrail,
  findPeople,
  standardizeFieldName,
};
