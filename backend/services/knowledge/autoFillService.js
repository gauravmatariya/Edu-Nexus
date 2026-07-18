/**
 * services/knowledge/autoFillService.js — AI Smart Auto Fill Engine.
 *
 * Given a set of field definitions and user context, this service:
 *  1. Normalizes each field name via FieldMapping (semantic matching)
 *  2. Searches 5 data sources in priority order
 *  3. Computes confidence scores
 *  4. Merges multiple sources (picks newest verified value)
 *  5. Detects conflicts between sources
 *  6. Returns structured auto-fill results
 *
 * Data Sources (priority order):
 *  1. Knowledge Base   — latest active KnowledgeRecord
 *  2. Completed forms  — previously submitted AssignedModules
 *  3. Previous modules — ActivityRecords from other modules
 *  4. Archived history — soft-deleted KnowledgeRecords
 *  5. User profile     — aggregated via buildProfile()
 */

const KnowledgeRecord = require("../../models/KnowledgeRecord");
const KnowledgeAudit  = require("../../models/KnowledgeAudit");
const { FieldMapping } = require("../../models/FieldMapping");
const { standardizeFieldName, buildProfile } = require("./index");

// ── In-memory mapping cache for fast fuzzy matching ──────────────────────
let _fuzzyCache = null;
let _fuzzyCacheTime = 0;
const FUZZY_CACHE_TTL = 5 * 60 * 1000; // 5 min

/**
 * Load all field mappings into a fast lookup structure.
 */
async function getFuzzyMappings() {
  const now = Date.now();
  if (_fuzzyCache && now - _fuzzyCacheTime < FUZZY_CACHE_TTL) {
    return _fuzzyCache;
  }

  const mappings = await FieldMapping.find({}).lean();

  // Build reverse lookup: normalized original name → standardKey
  const reverseLookup = new Map();
  const standardToDisplay = new Map();

  for (const m of mappings) {
    standardToDisplay.set(m.standardKey, m.displayLabel);
    // Map the standardKey itself
    reverseLookup.set(m.standardKey, m.standardKey);
    // Map all original names
    for (const orig of m.originalNames) {
      reverseLookup.set(orig.toLowerCase().trim(), m.standardKey);
    }
  }

  _fuzzyCache = { reverseLookup, standardToDisplay, mappings };
  _fuzzyCacheTime = now;
  return _fuzzyCache;
}

/**
 * Compute semantic similarity between two field names.
 * Returns a score 0-100.
 */
async function computeFieldSimilarity(fieldLabel, fieldName) {
  const { reverseLookup } = await getFuzzyMappings();

  const normalizedLabel = (fieldLabel || "").toLowerCase().trim();
  const normalizedName  = (fieldName || "").toLowerCase().trim();

  // Direct exact match on standardKey
  const labelKey = reverseLookup.get(normalizedLabel);
  const nameKey  = reverseLookup.get(normalizedName);

  if (labelKey) return { standardKey: labelKey, confidence: 100, matchType: "direct" };
  if (nameKey)  return { standardKey: nameKey,  confidence: 95,  matchType: "name_match" };

  // Token-based fuzzy matching
  const tokens = normalizedLabel.split(/[\s_\-\/\\]+/).filter(Boolean);
  if (tokens.length > 0) {
    for (const [orig, stdKey] of reverseLookup.entries()) {
      const origTokens = orig.split(/[\s_\-\/\\]+/).filter(Boolean);
      // Check if all tokens from one side appear in the other
      const forwardMatch = tokens.every(t => origTokens.some(ot => ot.includes(t) || t.includes(ot)));
      const reverseMatch = origTokens.every(ot => tokens.some(t => t.includes(ot) || ot.includes(t)));

      if (forwardMatch && reverseMatch) {
        return { standardKey: stdKey, confidence: 90, matchType: "token_match" };
      }
      if (forwardMatch || reverseMatch) {
        return { standardKey: stdKey, confidence: 82, matchType: "partial_token" };
      }
    }
  }

  // Fallback: create a slug from the field name
  const slugKey = (fieldName || fieldLabel || "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/(^_|_$)/g, "")
    .substring(0, 60);

  return { standardKey: slugKey, confidence: 0, matchType: "none" };
}

// ═══════════════════════════════════════════════════════════════════════════
// analyzeFields — Main auto-fill entry point
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Analyze a set of fields and find the best auto-fill values.
 *
 * @param {Object} params
 * @param {string} params.userId       — userUUID
 * @param {string} params.instituteId  — institute name
 * @param {string} params.moduleId     — current module ID
 * @param {string} params.department   — user department
 * @param {Array}  params.fields       — [{name, label, type}]
 * @returns {Object} { autoFilled, missing, conflicts, stats }
 */
async function analyzeFields({ userId, instituteId, moduleId, _department, fields }) {
  if (!Array.isArray(fields) || fields.length === 0) {
    return { autoFilled: [], missing: [], conflicts: [], stats: { total: 0, filled: 0, missing: 0 } };
  }

  const results = [];
  const conflicts = [];
  const missing = [];

  // ── Step 1: Build standardKey mapping for all fields ──────────────
  const fieldMappings = [];
  for (const field of fields) {
    const similarity = await computeFieldSimilarity(field.label, field.name);
    const standardKey = await standardizeFieldName(field.label, field.name);
    fieldMappings.push({
      ...field,
      standardKey,
      similarity,
    });
  }

  // ── Step 2: Batch-load all relevant knowledge records ──────────────
  const standardKeys = [...new Set(fieldMappings.map(f => f.standardKey))];
  const fieldNames   = [...new Set(fieldMappings.map(f => f.name))];

  // Source 1: Knowledge Base — active records for this user + institute
  const kbRecords = await KnowledgeRecord.find({
    instituteId,
    userId,
    status: "active",
    $or: [
      { standardKey: { $in: standardKeys } },
      { fieldName: { $in: fieldNames } },
    ],
  })
    .sort({ version: -1, updatedAt: -1 })
    .lean();

  // Source 2: Previously completed forms (AssignedModule submissions)
  let completedForms = [];
  try {
    const AssignedModule = require("../../models/AssignedModule");
    completedForms = await AssignedModule.find({
      userId,
      instituteName: instituteId,
      status: "submitted",
      moduleId: { $ne: moduleId }, // Exclude current module
    }, {
      formData: 1,
      moduleFields: 1,
      moduleId: 1,
      moduleName: 1,
      submittedAt: 1,
    })
      .sort({ submittedAt: -1 })
      .limit(20)
      .lean();
  } catch (err) {
    console.error("[AutoFill] AssignedModule lookup error:", err.message);
  }

  // Source 3: Previous modules (ActivityRecords)
  let activityRecords = [];
  try {
    const ActivityRecord = require("../../models/ActivityRecord");
    activityRecords = await ActivityRecord.find({
      userUUID: userId,
      instituteId,
      moduleName: { $ne: moduleId },
    }, {
      formFields: 1,
      moduleName: 1,
      updatedAt: 1,
    })
      .sort({ updatedAt: -1 })
      .limit(20)
      .lean();
  } catch (err) {
    console.error("[AutoFill] ActivityRecord lookup error:", err.message);
  }

  // Source 4: Archived history
  const archivedRecords = await KnowledgeRecord.find({
    instituteId,
    userId,
    status: "archived",
    $or: [
      { standardKey: { $in: standardKeys } },
      { fieldName: { $in: fieldNames } },
    ],
  })
    .sort({ version: -1, updatedAt: -1 })
    .lean();

  // Source 5: User profile (aggregated)
  const profile = await buildProfile(userId, instituteId);

  // ── Step 3: Match each field to the best value ──────────────────────
  for (const fieldMap of fieldMappings) {
    const candidates = [];

    // Source 1: Knowledge Base
    const kbMatch = kbRecords.find(
      r => r.fieldName === fieldMap.name || r.standardKey === fieldMap.standardKey
    );
    if (kbMatch && kbMatch.value !== "" && kbMatch.value !== null && kbMatch.value !== undefined) {
      const isExactField = kbMatch.fieldName === fieldMap.name;
      candidates.push({
        value: kbMatch.value,
        confidence: isExactField ? 100 : 95,
        source: "knowledge_base",
        sourceModule: kbMatch.originalModule || kbMatch.moduleId,
        sourceDate: kbMatch.updatedAt,
        version: kbMatch.version,
      });
    }

    // Source 2: Completed forms
    for (const form of completedForms) {
      if (!form.formData) continue;

      // Direct field name match
      if (form.formData[fieldMap.name] !== undefined && form.formData[fieldMap.name] !== "") {
        candidates.push({
          value: form.formData[fieldMap.name],
          confidence: 92,
          source: "completed_form",
          sourceModule: form.moduleName || form.moduleId,
          sourceDate: form.submittedAt,
        });
        break; // Take the most recent one
      }

      // Semantic match via field labels
      if (form.moduleFields && Array.isArray(form.moduleFields)) {
        for (const mf of form.moduleFields) {
          const mfStdKey = await standardizeFieldName(mf.label, mf.name);
          if (mfStdKey === fieldMap.standardKey && form.formData[mf.name] !== undefined && form.formData[mf.name] !== "") {
            candidates.push({
              value: form.formData[mf.name],
              confidence: 88,
              source: "completed_form",
              sourceModule: form.moduleName || form.moduleId,
              sourceDate: form.submittedAt,
            });
            break;
          }
        }
      }
    }

    // Source 3: Previous modules (ActivityRecords)
    for (const ar of activityRecords) {
      if (!ar.formFields) continue;

      // Direct field name match
      if (ar.formFields[fieldMap.name] !== undefined && ar.formFields[fieldMap.name] !== "") {
        candidates.push({
          value: ar.formFields[fieldMap.name],
          confidence: 85,
          source: "previous_module",
          sourceModule: ar.moduleName,
          sourceDate: ar.updatedAt,
        });
        break;
      }
    }

    // Source 4: Archived history
    const archMatch = archivedRecords.find(
      r => r.fieldName === fieldMap.name || r.standardKey === fieldMap.standardKey
    );
    if (archMatch && archMatch.value !== "" && archMatch.value !== null) {
      candidates.push({
        value: archMatch.value,
        confidence: 80,
        source: "archived_history",
        sourceModule: archMatch.originalModule || archMatch.moduleId,
        sourceDate: archMatch.updatedAt,
        version: archMatch.version,
      });
    }

    // Source 5: User profile
    const profileMatch = profile[fieldMap.standardKey];
    if (profileMatch && profileMatch.value !== "" && profileMatch.value !== null && profileMatch.value !== undefined) {
      candidates.push({
        value: profileMatch.value,
        confidence: 85,
        source: "user_profile",
        sourceModule: profileMatch.moduleId,
        sourceDate: profileMatch.updatedAt,
      });
    }

    // ── Resolve: pick the best candidate ──────────────────────────
    if (candidates.length === 0) {
      missing.push({
        fieldName: fieldMap.name,
        fieldLabel: fieldMap.label || fieldMap.name,
        fieldType: fieldMap.type || "text",
        standardKey: fieldMap.standardKey,
      });
      continue;
    }

    // Sort by confidence (desc), then by date (newest first)
    candidates.sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      const dateA = a.sourceDate ? new Date(a.sourceDate).getTime() : 0;
      const dateB = b.sourceDate ? new Date(b.sourceDate).getTime() : 0;
      return dateB - dateA;
    });

    const best = candidates[0];

    // Detect conflicts: if multiple candidates have different values
    const uniqueValues = [...new Set(candidates.map(c => String(c.value).trim().toLowerCase()))];
    if (uniqueValues.length > 1) {
      // Only flag as conflict if top candidates have high confidence but different values
      const highConfCandidates = candidates.filter(c => c.confidence >= 80);
      const highConfValues = [...new Set(highConfCandidates.map(c => String(c.value).trim().toLowerCase()))];

      if (highConfValues.length > 1) {
        conflicts.push({
          fieldName: fieldMap.name,
          fieldLabel: fieldMap.label || fieldMap.name,
          candidates: highConfCandidates.slice(0, 3).map(c => ({
            value: c.value,
            confidence: c.confidence,
            source: c.source,
            sourceModule: c.sourceModule,
            sourceDate: c.sourceDate,
          })),
        });
      }
    }

    results.push({
      fieldName: fieldMap.name,
      fieldLabel: fieldMap.label || fieldMap.name,
      fieldType: fieldMap.type || "text",
      standardKey: fieldMap.standardKey,
      value: best.value,
      confidence: best.confidence,
      source: best.source,
      sourceModule: best.sourceModule,
      sourceDate: best.sourceDate,
      matchType: fieldMap.similarity.matchType,
    });
  }

  return {
    autoFilled: results,
    missing,
    conflicts,
    stats: {
      total: fields.length,
      filled: results.length,
      missing: missing.length,
      conflicts: conflicts.length,
      highConfidence: results.filter(r => r.confidence >= 95).length,
      needsConfirmation: results.filter(r => r.confidence >= 80 && r.confidence < 95).length,
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// learnValues — Save confirmed auto-fill values back to Knowledge Base
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Learn from user-confirmed values. Saves each confirmed field
 * as a KnowledgeRecord with dataSource = "auto_fill".
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string} params.instituteId
 * @param {string} params.moduleId
 * @param {string} params.department
 * @param {string} params.username
 * @param {Array}  params.entries — [{fieldName, fieldLabel, value, standardKey, fieldType}]
 * @returns {Object} { learned, skipped }
 */
async function learnValues({ userId, instituteId, moduleId, department, username, entries }) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { learned: 0, skipped: 0 };
  }

  let learned = 0;
  let skipped = 0;
  const auditBatch = [];

  for (const entry of entries) {
    const value = entry.value !== null && entry.value !== undefined
      ? String(entry.value).trim()
      : "";

    if (value === "") {
      skipped++;
      continue;
    }

    const standardKey = entry.standardKey || await standardizeFieldName(entry.fieldLabel, entry.fieldName);

    // Check if this exact value already exists
    const existing = await KnowledgeRecord.findOne({
      instituteId,
      userId,
      standardKey,
      status: "active",
    })
      .sort({ version: -1 })
      .lean();

    if (existing && String(existing.value).trim() === value) {
      skipped++;
      continue; // Already in KB, no need to re-learn
    }

    // If existing record has different value, archive it
    if (existing) {
      await KnowledgeRecord.updateOne(
        { _id: existing._id },
        { $set: { status: "archived", updatedBy: username } }
      );

      auditBatch.push({
        knowledgeRecordId: existing._id,
        action: "archive",
        fieldName: entry.fieldName,
        oldValue: existing.value,
        newValue: null,
        version: existing.version,
        performedBy: userId,
        username,
        role: "",
        ipAddress: "",
        instituteId,
        moduleId,
        reason: "Superseded by auto-fill confirmation",
      });
    }

    // Create new knowledge record
    const newRecord = await KnowledgeRecord.create({
      instituteId,
      department: department || "",
      userId,
      moduleId,
      recordId: `autofill_${Date.now().toString(36)}`,
      fieldName: entry.fieldName,
      fieldLabel: entry.fieldLabel || entry.fieldName,
      fieldType: entry.fieldType || "text",
      standardKey,
      value,
      version: existing ? existing.version + 1 : 1,
      status: "active",
      confidence: 1.0,
      dataSource: "auto_fill",
      createdBy: username,
      updatedBy: username,
      originalModule: moduleId,
      originalForm: "auto_fill",
    });

    auditBatch.push({
      knowledgeRecordId: newRecord._id,
      action: existing ? "update" : "create",
      fieldName: entry.fieldName,
      oldValue: existing ? existing.value : null,
      newValue: value,
      version: newRecord.version,
      performedBy: userId,
      username,
      role: "",
      ipAddress: "",
      instituteId,
      moduleId,
      reason: "Auto-fill value confirmed by user",
    });

    learned++;
  }

  // Bulk insert audit entries
  if (auditBatch.length > 0) {
    await KnowledgeAudit.insertMany(auditBatch);
  }

  return { learned, skipped };
}

module.exports = {
  analyzeFields,
  learnValues,
  computeFieldSimilarity,
};
