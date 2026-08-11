/**
 * services/duplicateDetector.js — Smart Duplicate Detection for BIN.
 *
 * Before any record is permanently deleted or moved to BIN, call
 * checkDuplicate() to determine whether it's a genuine duplicate.
 *
 * Confidence Hierarchy (higher = stronger evidence of duplication):
 *   ≥ 0.98 — Exact unique-ID + all normalized fields match     → PERMANENT_DELETE
 *   ≥ 0.95 — All normalized non-trivial fields match exactly    → PERMANENT_DELETE
 *   ≥ 0.90 — Same unique ID + same year/semester + ≥90% fields → PERMANENT_DELETE
 *   0.70–0.89 — High fuzzy similarity (RapidFuzz-style)         → KEEP IN BIN (signal)
 *   < 0.70 — Insufficient evidence                              → KEEP IN BIN
 *
 * Safety guarantees:
 *   - Same name + different unique ID         → NOT a duplicate
 *   - Same unique ID + different year/sem     → NOT a duplicate
 *   - Fuzzy similarity alone                 → NEVER permanent delete
 *   - When in doubt                          → Keep in BIN
 *   - All comparisons are institute-scoped   → RBAC enforced
 */

"use strict";

const ActivityRecord = require("../models/ActivityRecord");
const { FieldMapping } = require("../models/FieldMapping");
const logger = require("../utils/logger");

// Fields in these categories are treated as identity anchors.
// Two records sharing the same identity anchor values in different years
// are HISTORICAL, not duplicates.
const UNIQUE_ID_STANDARD_KEYS = new Set([
  "employee_id",
  "orcid",
]);

// These fields are checked for "contextual uniqueness" — if they differ,
// the records are likely historical, not duplicates.
const TEMPORAL_STANDARD_KEYS = new Set([
  "start_date",
  "end_date",
]);

// Confidence thresholds
const THRESHOLD_PERMANENT_DELETE_EXACT_ID  = 0.98;
const THRESHOLD_PERMANENT_DELETE_FULL      = 0.95;
const THRESHOLD_PERMANENT_DELETE_STRONG    = 0.90;

// ── Normalization helpers ─────────────────────────────────────────────────────

/**
 * Normalize a string value for comparison:
 *  - Trim whitespace
 *  - Lowercase
 *  - Unicode normalize (NFC)
 *  - Collapse multiple spaces
 *  - Normalize common date formats → ISO date fragment
 */
function normalizeValue(val) {
  if (val === null || val === undefined) return "";
  const s = String(val)
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  // Try to normalize common date formats to YYYY-MM-DD
  const dateMatch = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dateMatch) {
    const [, d, m, y] = dateMatch;
    const year = y.length === 2 ? `20${y}` : y;
    return `${year}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  return s;
}

/**
 * Compute the ratio of matching fields between two formField objects.
 * Ignores empty/null fields.
 * Returns a number 0–1.
 */
function computeFieldOverlap(fieldsA, fieldsB) {
  if (!fieldsA || !fieldsB) return 0;

  const keysA = Object.keys(fieldsA).filter((k) => fieldsA[k] !== "" && fieldsA[k] != null);
  const keysB = Object.keys(fieldsB).filter((k) => fieldsB[k] !== "" && fieldsB[k] != null);

  const allKeys = new Set([...keysA, ...keysB]);
  if (allKeys.size === 0) return 1; // Both empty → same

  let matches = 0;
  for (const key of allKeys) {
    const vA = normalizeValue(fieldsA[key]);
    const vB = normalizeValue(fieldsB[key]);
    if (vA && vB && vA === vB) matches++;
  }

  return matches / allKeys.size;
}

/**
 * Simple character-level similarity ratio (approximates Levenshtein ratio).
 * Used as a lightweight fuzzy match without external dependencies.
 *
 * Returns a number 0–1.
 */
function simpleSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;

  const longer = a.length >= b.length ? a : b;
  const shorter = a.length < b.length ? a : b;

  if (longer.length === 0) return 1;

  // Count matching characters in order (longest common subsequence approximation)
  let matches = 0;
  let j = 0;
  for (let i = 0; i < shorter.length; i++) {
    while (j < longer.length && longer[j] !== shorter[i]) j++;
    if (j < longer.length) { matches++; j++; }
  }

  return (2 * matches) / (longer.length + shorter.length);
}

// ── Field mapping cache ───────────────────────────────────────────────────────

let _mappingCache = null;
let _mappingCacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000;

async function getIdentityMappings() {
  const now = Date.now();
  if (_mappingCache && now - _mappingCacheTime < CACHE_TTL) return _mappingCache;

  const mappings = await FieldMapping.find({ category: "identity" }).lean();
  _mappingCache = mappings;
  _mappingCacheTime = now;
  return mappings;
}

/**
 * Build a map of standardKey → [fieldName aliases] for quick lookup.
 */
async function buildStandardKeyAliasMap() {
  const mappings = await getIdentityMappings();
  const map = {};
  for (const m of mappings) {
    map[m.standardKey] = m.originalNames || [];
  }
  return map;
}

/**
 * Extract unique-identifier values from a formFields object using known
 * standardKey alias mappings.
 *
 * Returns { standardKey → normalizedValue } for all identity fields found.
 */
async function extractIdentifiers(formFields) {
  if (!formFields) return {};
  const aliasMap = await buildStandardKeyAliasMap();
  const identifiers = {};

  for (const [stdKey, aliases] of Object.entries(aliasMap)) {
    // Check the standardKey name itself
    if (formFields[stdKey] != null && formFields[stdKey] !== "") {
      identifiers[stdKey] = normalizeValue(formFields[stdKey]);
      continue;
    }
    // Check all known aliases (case-insensitive)
    for (const alias of aliases) {
      const matchKey = Object.keys(formFields).find(
        (k) => k.toLowerCase().trim() === alias.toLowerCase().trim()
      );
      if (matchKey && formFields[matchKey] != null && formFields[matchKey] !== "") {
        identifiers[stdKey] = normalizeValue(formFields[matchKey]);
        break;
      }
    }
  }

  return identifiers;
}

// ── Main duplicate check ──────────────────────────────────────────────────────

/**
 * Check whether a record being deleted is a confirmed duplicate.
 *
 * @param {Object} params
 * @param {Object} params.record           The ActivityRecord being deleted (Mongoose doc or lean obj)
 * @param {string} params.instituteId      Institute name/ID (for RBAC scoping)
 * @param {string} [params.excludeId]      MongoDB _id of the record being deleted (to exclude from comparison)
 *
 * @returns {Promise<{
 *   isDuplicate: boolean,
 *   shouldPermanentlyDelete: boolean,
 *   confidence: number,
 *   matchedRecordId: string|null,
 *   reason: string,
 *   auditDetails: Object
 * }>}
 */
async function checkDuplicate({ record, instituteId, excludeId }) {
  const startTime = Date.now();

  const formFields = record.formFields || {};
  const moduleId   = record.moduleId   || record.moduleName;

  // Guard: if the record has no formFields, it can't be meaningfully compared
  if (!formFields || Object.keys(formFields).length === 0) {
    return _noMatch("No form fields to compare.");
  }

  try {
    // Extract identity anchors (enrollment no, employee ID, etc.)
    const identifiers = await extractIdentifiers(formFields);

    // Build the base search filter: same institute + same module + not in recycle bin + not this record
    const baseFilter = {
      instituteId: instituteId,
      inRecycleBin: { $ne: true },
    };
    if (excludeId) {
      baseFilter._id = { $ne: excludeId };
    }
    if (moduleId) {
      baseFilter.$or = [{ moduleId }, { moduleName: moduleId }];
    }

    // Fetch candidates from the same module in the same institute (limit to prevent performance issues)
    const candidates = await ActivityRecord.find(baseFilter)
      .select("_id moduleId moduleName formFields instituteId createdAt")
      .limit(500)
      .lean();

    if (candidates.length === 0) {
      return _noMatch("No candidates found in the same module.");
    }

    // ── Strategy 1: Exact unique-ID match ──────────────────────────────────
    // If we have unique IDs AND they match AND ALL other fields also match → very strong duplicate
    if (Object.keys(identifiers).some(k => UNIQUE_ID_STANDARD_KEYS.has(k))) {
      for (const candidate of candidates) {
        const candidateIdentifiers = await extractIdentifiers(candidate.formFields || {});

        // Check if the unique IDs match
        let idMatchCount = 0;
        let idCompareCount = 0;
        for (const key of UNIQUE_ID_STANDARD_KEYS) {
          if (identifiers[key] && candidateIdentifiers[key]) {
            idCompareCount++;
            if (identifiers[key] === candidateIdentifiers[key]) idMatchCount++;
          }
        }

        if (idCompareCount > 0 && idMatchCount === idCompareCount) {
          // Unique IDs match — now check if temporal context also matches
          // If temporal context DIFFERS → these are historical records, not duplicates
          const temporalDiffers = _temporalContextDiffers(formFields, candidate.formFields);
          if (temporalDiffers) {
            // Historical record — preserve it
            continue;
          }

          // Check full field overlap
          const overlap = computeFieldOverlap(formFields, candidate.formFields);
          if (overlap >= 0.98) {
            return _match(
              candidate._id.toString(),
              THRESHOLD_PERMANENT_DELETE_EXACT_ID,
              `Exact unique-ID match + ${Math.round(overlap * 100)}% field overlap. IDs: ${JSON.stringify(identifiers)}`,
              startTime
            );
          }
          if (overlap >= 0.90) {
            return _match(
              candidate._id.toString(),
              THRESHOLD_PERMANENT_DELETE_STRONG,
              `Unique-ID match + ${Math.round(overlap * 100)}% field overlap.`,
              startTime
            );
          }
        }
      }
    }

    // ── Strategy 2: Full normalized field match (no unique ID needed) ──────
    for (const candidate of candidates) {
      const overlap = computeFieldOverlap(formFields, candidate.formFields);
      if (overlap >= 0.98) {
        // Extra safety: temporal context must also match to call this a duplicate
        const temporalDiffers = _temporalContextDiffers(formFields, candidate.formFields);
        if (temporalDiffers) continue;

        return _match(
          candidate._id.toString(),
          THRESHOLD_PERMANENT_DELETE_FULL,
          `All normalized fields match (${Math.round(overlap * 100)}% overlap). Exact duplicate.`,
          startTime
        );
      }
    }

    // ── Strategy 3: High fuzzy similarity (detection signal only — no delete) ─
    // We still report the best candidate so admins can review, but we never
    // automatically permanently delete based on fuzzy alone.
    let bestFuzzyScore = 0;
    let bestFuzzyId    = null;

    for (const candidate of candidates) {
      // Compute a quick combined similarity across all shared string fields
      const sharedKeys = Object.keys(formFields).filter(
        (k) => formFields[k] && candidate.formFields?.[k]
      );
      if (sharedKeys.length === 0) continue;

      let totalSim = 0;
      for (const key of sharedKeys) {
        totalSim += simpleSimilarity(
          normalizeValue(formFields[key]),
          normalizeValue(candidate.formFields?.[key])
        );
      }
      const avgSim = totalSim / sharedKeys.length;
      if (avgSim > bestFuzzyScore) {
        bestFuzzyScore = avgSim;
        bestFuzzyId = candidate._id.toString();
      }
    }

    if (bestFuzzyScore >= 0.92) {
      // High similarity but NOT enough to auto-delete — keep in BIN with signal
      return {
        isDuplicate: true,
        shouldPermanentlyDelete: false,  // ← never auto-delete on fuzzy alone
        confidence: Math.round(bestFuzzyScore * 100) / 100,
        matchedRecordId: bestFuzzyId,
        reason: `High fuzzy similarity (${Math.round(bestFuzzyScore * 100)}%) to existing record. Moved to BIN for review.`,
        auditDetails: { strategy: "fuzzy", elapsed: Date.now() - startTime },
      };
    }

    return _noMatch(`No duplicate found after ${Date.now() - startTime}ms.`);
  } catch (err) {
    logger.warn("DuplicateDetector: error during check (non-fatal)", { error: err.message });
    // Always default to NOT deleting permanently on error
    return _noMatch(`Error during duplicate check: ${err.message}`);
  }
}

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Returns true if two records differ in temporal context (year, semester, academic year).
 * This prevents treating records from different years as duplicates.
 */
function _temporalContextDiffers(fieldsA, fieldsB) {
  const temporalKeys = [
    "year", "academic_year", "ay", "semester", "sem",
    "academic year", "academicYear",
  ];

  for (const key of temporalKeys) {
    const vA = normalizeValue(fieldsA?.[key]);
    const vB = normalizeValue(fieldsB?.[key]);
    if (vA && vB && vA !== vB) return true;
  }
  return false;
}

function _match(matchedRecordId, confidence, reason, startTime) {
  return {
    isDuplicate: true,
    shouldPermanentlyDelete: confidence >= THRESHOLD_PERMANENT_DELETE_STRONG,
    confidence,
    matchedRecordId,
    reason,
    auditDetails: { strategy: "deterministic", elapsed: Date.now() - startTime },
  };
}

function _noMatch(reason) {
  return {
    isDuplicate: false,
    shouldPermanentlyDelete: false,
    confidence: 0,
    matchedRecordId: null,
    reason,
    auditDetails: {},
  };
}

module.exports = { checkDuplicate };
