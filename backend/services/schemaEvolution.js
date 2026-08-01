/**
 * services/schemaEvolution.js — Version-aware module field migration.
 *
 * When a module's field definitions change (via PUT /api/modules/:id),
 * this service:
 *
 *  1. computeDiff(oldFields, newFields)
 *     → { added, removed, renamed, typeChanged }
 *
 *  2. migrate(moduleId, diff, session)
 *     → Queues background jobs to propagate changes to all ActivityRecords.
 *
 * Design principles:
 *  - NEVER delete historical data. Removed fields are archived as _archived_<name>.
 *  - Renamed fields are detected by matching standardKey or identical label.
 *  - Type changes attempt coercion; failures are logged, not thrown.
 *  - New required fields flag affected records for re-validation.
 *  - All migration is non-blocking (setImmediate batched writes).
 */

const mongoose       = require("mongoose");
const ActivityRecord = require("../models/ActivityRecord");
const RevisionHistory = require("../models/RevisionHistory");
const crypto         = require("crypto");

/**
 * Compute the diff between two field arrays.
 *
 * @param {Array} oldFields  — Previous Module.fields
 * @param {Array} newFields  — Updated Module.fields
 * @returns {{ added, removed, renamed, typeChanged, unchanged }}
 */
function computeDiff(oldFields = [], newFields = []) {
  const oldMap = new Map(oldFields.map(f => [f.name, f]));
  const newMap = new Map(newFields.map(f => [f.name, f]));

  const added       = [];
  const removed     = [];
  const renamed     = [];
  const typeChanged = [];
  const unchanged   = [];

  // Detect renamed fields: same standardKey or identical normalized label but different name
  const matchByKey = (oldField, newField) => {
    if (oldField.standardKey && oldField.standardKey === newField.standardKey) return true;
    const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "_");
    if (norm(oldField.label) === norm(newField.label)) return true;
    return false;
  };

  const matchedOld = new Set();
  const matchedNew = new Set();

  // Pass 1: exact name matches
  for (const [name, newF] of newMap) {
    if (oldMap.has(name)) {
      const oldF = oldMap.get(name);
      matchedOld.add(name);
      matchedNew.add(name);
      if (oldF.type !== newF.type) {
        typeChanged.push({ oldField: oldF, newField: newF });
      } else {
        unchanged.push(newF);
      }
    }
  }

  // Pass 2: renamed — old field not matched yet, new field not matched yet, but metadata matches
  for (const [oldName, oldF] of oldMap) {
    if (matchedOld.has(oldName)) continue;
    for (const [newName, newF] of newMap) {
      if (matchedNew.has(newName)) continue;
      if (matchByKey(oldF, newF)) {
        renamed.push({ oldField: oldF, newField: newF });
        matchedOld.add(oldName);
        matchedNew.add(newName);
        break;
      }
    }
  }

  // Pass 3: remaining old = removed, remaining new = added
  for (const [name, f] of oldMap) {
    if (!matchedOld.has(name)) removed.push(f);
  }
  for (const [name, f] of newMap) {
    if (!matchedNew.has(name)) added.push(f);
  }

  return { added, removed, renamed, typeChanged, unchanged };
}

/**
 * Attempt type coercion for a field value.
 */
function coerce(value, targetType) {
  if (value === null || value === undefined || value === "") return value;
  const s = String(value).trim();
  switch (targetType) {
    case "number":
      { const n = Number(s); return isNaN(n) ? null : n; }
    case "text":
    case "textarea":
    case "richtext":
    case "email":
    case "phone":
    case "url":
      return s;
    case "date":
    case "month":
      { const d = new Date(s); return isNaN(d) ? null : s; }
    case "year":
      { const y = parseInt(s, 10); return isNaN(y) ? null : String(y); }
    default:
      return value;
  }
}

/**
 * Migrate all ActivityRecords for a module after a field schema change.
 *
 * @param {string} moduleId    — Module.moduleId
 * @param {string} instituteName — for scoping
 * @param {object} diff        — result of computeDiff()
 * @param {object} actor       — { userId, username }
 */
async function migrate(moduleId, instituteName, diff, actor) {
  const { removed, renamed, typeChanged, added } = diff;

  // Nothing to migrate?
  if (!removed.length && !renamed.length && !typeChanged.length && !added.length) return;

  const BATCH_SIZE = 200;
  let skip = 0;
  let totalProcessed = 0;
  const coercionErrors = [];

  // Process in batches to avoid memory pressure
  while (true) {
    const records = await ActivityRecord.find(
      { $or: [{ moduleId }, { moduleName: moduleId }] },
      { _id: 1, formFields: 1, version: 1 }
    ).skip(skip).limit(BATCH_SIZE).lean();

    if (records.length === 0) break;

    const bulkOps = [];

    for (const record of records) {
      const fields  = { ...(record.formFields || {}) };
      let changed   = false;

      // ── Archive removed fields (never delete) ─────────────────────────────
      for (const oldF of removed) {
        if (oldF.name in fields) {
          fields[`_archived_${oldF.name}`] = fields[oldF.name];
          delete fields[oldF.name];
          changed = true;
        }
      }

      // ── Migrate renamed fields ────────────────────────────────────────────
      for (const { oldField, newField } of renamed) {
        if (oldField.name in fields) {
          fields[newField.name] = fields[oldField.name];
          fields[`_archived_${oldField.name}`] = fields[oldField.name];
          delete fields[oldField.name];
          changed = true;
        }
      }

      // ── Attempt type coercion for changed types ────────────────────────────
      for (const { oldField, newField } of typeChanged) {
        if (newField.name in fields) {
          const coerced = coerce(fields[newField.name], newField.type);
          if (coerced === null && fields[newField.name] !== "") {
            coercionErrors.push({
              recordId: record._id,
              field:    newField.name,
              original: fields[newField.name],
              from:     oldField.type,
              to:       newField.type,
            });
            // Archive original, set to null
            fields[`_archived_${newField.name}`] = fields[newField.name];
            fields[newField.name] = null;
          } else if (coerced !== fields[newField.name]) {
            fields[newField.name] = coerced;
          }
          changed = true;
        }
      }

      if (changed) {
        bulkOps.push({
          updateOne: {
            filter: { _id: record._id },
            update: {
              $set: {
                formFields: fields,
                version:    (record.version || 1) + 1,
              },
            },
          },
        });
      }
    }

    if (bulkOps.length > 0) {
      await ActivityRecord.bulkWrite(bulkOps, { ordered: false });
    }

    // Flag records with newly-required fields as needing re-validation
    const newRequired = added.filter(f => f.required);
    if (newRequired.length > 0) {
      await ActivityRecord.updateMany(
        { $or: [{ moduleId }, { moduleName: moduleId }] },
        {
          $set: {
            "validationState.isValid": false,
            "validationState.errors": [{
              field:    newRequired.map(f => f.name).join(", "),
              code:     "NEW_REQUIRED_FIELD",
              message:  `New required field(s) added: ${newRequired.map(f => f.label).join(", ")}. Please re-submit.`,
              severity: "error",
            }],
          },
        }
      );
    }

    totalProcessed += records.length;
    skip += BATCH_SIZE;
    if (records.length < BATCH_SIZE) break;
  }

  // Write coercion error summary as RevisionHistory note
  if (coercionErrors.length > 0) {
    try {
      await RevisionHistory.create({
        entityId:   moduleId,
        entityType: "SchemaEvolution",
        snapshot:   { coercionErrors, totalProcessed },
        version:    Date.now(),
        modifiedBy: actor?.userId || "system",
        reason:     `Schema evolution migration — ${coercionErrors.length} coercion failures`,
        hash:       crypto.createHash("sha256")
          .update(JSON.stringify(coercionErrors))
          .digest("hex").substring(0, 32),
        instituteId: instituteName || "",
      });
    } catch (e) {
      console.error("[SchemaEvolution] RevisionHistory write failed:", e.message);
    }
  }

  console.log(
    `[SchemaEvolution] moduleId=${moduleId}: ` +
    `${totalProcessed} records migrated, ` +
    `${coercionErrors.length} coercion failure(s).`
  );

  return { totalProcessed, coercionErrors };
}

module.exports = { computeDiff, migrate };
