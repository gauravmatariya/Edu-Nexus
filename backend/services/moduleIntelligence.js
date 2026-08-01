/**
 * services/moduleIntelligence.js — Module Duplicate Detection & Knowledge Learning.
 *
 * Phase 3: Implements the institutional module intelligence layer.
 *
 * Core functions:
 *   findSimilarModules(instituteId, moduleName, fieldNames[])
 *     → { match: null | { record, similarity, action } }
 *
 *   learnModule(instituteId, moduleData, opts)
 *     → upsert ModuleKnowledge record (create or version-bump)
 *
 * Similarity: Jaccard coefficient over sorted, normalized field fingerprints.
 *
 * Thresholds:
 *   ≥ 0.85  — NEAR_IDENTICAL  → recommended action: VERSION_BUMP
 *   ≥ 0.60  — SIMILAR         → recommended action: MERGE (prompt user)
 *   < 0.60  — INDEPENDENT     → no relation; create new record
 */

const ModuleKnowledge = require("../models/ModuleKnowledge");
const logger = require("../utils/logger");

const NEAR_IDENTICAL_THRESHOLD = 0.85;
const SIMILAR_THRESHOLD = 0.60;

/**
 * Find the most similar existing module for a given institute.
 *
 * @param {string} instituteId
 * @param {string} moduleName
 * @param {string[]} fieldNames  — raw field labels / names from AI response
 * @returns {Promise<{match: null|{record, similarity, action, recommendedAction}}>}
 */
async function findSimilarModules(instituteId, moduleName, fieldNames) {
  if (!instituteId || !Array.isArray(fieldNames) || fieldNames.length === 0) {
    return { match: null };
  }

  const incoming = _buildFingerprint(fieldNames);
  if (incoming.length === 0) return { match: null };

  // Search by institute. Filter by category later if category is provided.
  // We load a bounded set (max 200) to avoid full-collection scans.
  const candidates = await ModuleKnowledge.find({ instituteId })
    .sort({ usageCount: -1, lastSeenAt: -1 })
    .limit(200)
    .lean();

  if (candidates.length === 0) return { match: null };

  let bestMatch = null;
  let bestSimilarity = 0;

  for (const candidate of candidates) {
    const existing = candidate.fieldFingerprint || [];
    if (existing.length === 0) continue;

    const sim = _jaccard(new Set(incoming), new Set(existing));
    if (sim > bestSimilarity) {
      bestSimilarity = sim;
      bestMatch = candidate;
    }
  }

  if (!bestMatch || bestSimilarity < SIMILAR_THRESHOLD) {
    return { match: null };
  }

  const action =
    bestSimilarity >= NEAR_IDENTICAL_THRESHOLD ? "VERSION_BUMP" : "MERGE";

  return {
    match: {
      record: bestMatch,
      similarity: Math.round(bestSimilarity * 100) / 100,
      action,
      recommendedAction: action,
      existingModuleId: bestMatch.linkedModuleId || null,
      existingModuleName: bestMatch.moduleName,
      similarityLabel:
        bestSimilarity >= NEAR_IDENTICAL_THRESHOLD ? "Near Identical" : "Similar",
    },
  };
}

/**
 * Upsert a ModuleKnowledge record for a newly created module.
 * Called after every successful module creation in generate-modules.
 *
 * @param {string} instituteId
 * @param {Object} moduleData
 * @param {string} moduleData.name
 * @param {string} moduleData.category
 * @param {Array}  moduleData.fields       — field defs [{name, label, standardKey, …}]
 * @param {string} moduleData.sourceDocumentId
 * @param {Object} moduleData.sourceRef
 * @param {string} moduleData.linkedModuleId  — the MongoDB Module._id string
 * @param {number} moduleData.confidence
 * @param {number} moduleData.qualityScore
 * @param {Object} opts
 * @param {string} opts.changedBy
 * @param {string} opts.reason
 */
async function learnModule(instituteId, moduleData, opts = {}) {
  if (!instituteId || !moduleData?.name) return;

  const {
    name,
    category = "unknown",
    fields = [],
    sourceDocumentId = "",
    sourceRef = {},
    linkedModuleId = "",
    confidence = 80,
    qualityScore = 100,
  } = moduleData;

  const normalizedName = _normalize(name);
  const fingerprint = _buildFingerprint(
    fields.map((f) => f.standardKey || f.label || f.name)
  );

  try {
    const existing = await ModuleKnowledge.findOne({ instituteId, normalizedName });

    if (existing) {
      // Version bump: save old fingerprint to history then update
      const prevVersion = existing.version || 1;
      existing.versionHistory.push({
        version: prevVersion,
        fieldFingerprint: existing.fieldFingerprint,
        changedAt: new Date(),
        changedBy: opts.changedBy || "system",
        reason: opts.reason || "Module re-detected from document upload",
      });
      existing.version = prevVersion + 1;
      existing.fieldFingerprint = fingerprint;
      existing.fieldDefinitions = fields;
      existing.linkedModuleId = linkedModuleId || existing.linkedModuleId;
      existing.sourceDocumentId = sourceDocumentId;
      existing.sourceRef = sourceRef;
      existing.confidence = confidence;
      existing.qualityScore = qualityScore;
      existing.usageCount = (existing.usageCount || 1) + 1;
      existing.lastSeenAt = new Date();
      await existing.save();

      logger.info("ModuleIntelligence: knowledge record updated (version bump)", {
        instituteId,
        moduleName: name,
        newVersion: existing.version,
        usageCount: existing.usageCount,
      });
    } else {
      await ModuleKnowledge.create({
        instituteId,
        moduleName: name,
        normalizedName,
        category,
        fieldFingerprint: fingerprint,
        fieldDefinitions: fields,
        sourceDocumentId,
        sourceRef,
        linkedModuleId,
        confidence,
        qualityScore,
        usageCount: 1,
        lastSeenAt: new Date(),
        version: 1,
        versionHistory: [],
      });

      logger.info("ModuleIntelligence: new knowledge record created", {
        instituteId,
        moduleName: name,
        fieldCount: fields.length,
        fingerprint: fingerprint.slice(0, 5),
      });
    }
  } catch (err) {
    // Non-fatal — learning failure must never block module creation
    logger.warn("ModuleIntelligence: learnModule failed (non-fatal)", {
      instituteId,
      moduleName: name,
      error: err.message,
    });
  }
}

/**
 * Get all ModuleKnowledge records for an institute (analytics / admin view).
 * @param {string} instituteId
 * @param {Object} opts  { category, limit }
 */
async function listKnowledge(instituteId, { category, limit = 100 } = {}) {
  const filter = { instituteId };
  if (category) filter.category = category;
  return ModuleKnowledge.find(filter)
    .sort({ usageCount: -1, lastSeenAt: -1 })
    .limit(limit)
    .select("-fieldDefinitions -versionHistory")
    .lean();
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Jaccard similarity between two sets.
 * |A ∩ B| / |A ∪ B|
 */
function _jaccard(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1.0;
  const intersection = new Set([...setA].filter((x) => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return intersection.size / union.size;
}

/**
 * Build a sorted fingerprint array from raw field labels/keys.
 * Normalization ensures "Faculty Name" == "faculty_name" == "facultyName".
 */
function _buildFingerprint(rawLabels) {
  const normalized = rawLabels
    .filter(Boolean)
    .map((l) => _normalize(l))
    .filter((l) => l.length > 1 && !_isSerialNumber(l));
  return [...new Set(normalized)].sort();
}

/**
 * Convert any label to a minimal snake_case key.
 */
function _normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .substring(0, 60);
}

/**
 * Skip serial/index fields from fingerprints — they add noise.
 */
function _isSerialNumber(key) {
  return /^(sr_no|s_no|sl_no|sno|serial|index|no|sr)$/.test(key);
}

module.exports = {
  findSimilarModules,
  learnModule,
  listKnowledge,
  _jaccard, // exported for unit tests
};
