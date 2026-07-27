/**
 * accreditationEngine.js — Real accreditation readiness computation.
 *
 * Maps institutional KnowledgeRecords (by standardKey) to accreditation
 * evidence requirements per framework (NAAC, NIRF, NBA).
 *
 * For each criterion/parameter:
 *   - Checks how many evidence keys have at least one active KnowledgeRecord
 *   - Computes coverage % and readiness score
 *   - Identifies gaps (missing evidence keys)
 *   - Returns overall framework readiness score (0-100)
 */

const path          = require("path");
const KnowledgeRecord = require("../models/KnowledgeRecord");
const AssignedModule  = require("../models/AssignedModule");
const { User }        = require("../models/User");

// Load framework definitions
const NAAC_CRITERIA = require("../config/accreditation/naac_criteria.json");
const NIRF_PARAMS   = require("../config/accreditation/nirf_parameters.json");
const NBA_CRITERIA  = require("../config/accreditation/nba_criteria.json");

const FRAMEWORKS = { naac: NAAC_CRITERIA, nirf: NIRF_PARAMS, nba: NBA_CRITERIA };

/**
 * For a given institute, retrieves all unique standardKeys that have active records.
 * This is the evidential "fingerprint" of the institution.
 */
async function getInstitutionalEvidenceKeys(instituteId) {
  const records = await KnowledgeRecord.distinct("standardKey", {
    instituteId,
    status: "active",
    standardKey: { $ne: "" }
  });
  return new Set(records.map(k => k.toLowerCase()));
}

/**
 * Computes readiness for a single criterion/parameter given the evidence set.
 * @param {string[]} evidenceKeys - Keys required for this criterion
 * @param {Set<string>} availableKeys - Keys available in the institution's KB
 * @returns {{ score: number, coverage: number, found: string[], missing: string[] }}
 */
function scoreCriterion(evidenceKeys, availableKeys) {
  const found   = [];
  const missing = [];

  for (const key of evidenceKeys) {
    const normalized = key.toLowerCase();
    // Check exact match or substring match (e.g., "publication" matches "publicationCount")
    const hasEvidence = [...availableKeys].some(k => k.includes(normalized) || normalized.includes(k));
    if (hasEvidence) {
      found.push(key);
    } else {
      missing.push(key);
    }
  }

  const coverage = evidenceKeys.length > 0
    ? Math.round((found.length / evidenceKeys.length) * 100) : 0;

  return { coverage, found, missing };
}

/**
 * Computes full NAAC readiness for an institution.
 */
async function computeNAACReadiness(instituteId) {
  const availableKeys = await getInstitutionalEvidenceKeys(instituteId);

  // Additional checks from submissions
  const submittedModuleIds = await AssignedModule.distinct("moduleId", {
    instituteId, status: "submitted"
  });

  let totalScore = 0;
  let maxScore = 0;
  const criteriaResults = [];

  for (const criterion of NAAC_CRITERIA.criteria) {
    let criterionCoverage = 0;
    const indicatorResults = [];

    for (const ki of criterion.keyIndicators) {
      const { coverage, found, missing } = scoreCriterion(ki.evidenceKeys, availableKeys);
      criterionCoverage += coverage;
      indicatorResults.push({
        id: ki.id,
        name: ki.name,
        coverage,
        found: found.length,
        missing,
        metrics: ki.metrics
      });
    }

    const avgCoverage = criterion.keyIndicators.length > 0
      ? Math.round(criterionCoverage / criterion.keyIndicators.length) : 0;

    const weightedScore = (avgCoverage / 100) * criterion.weight;
    totalScore += weightedScore;
    maxScore   += criterion.weight;

    criteriaResults.push({
      id: criterion.id,
      name: criterion.name,
      weight: criterion.weight,
      color: criterion.color,
      readinessScore: avgCoverage,
      keyIndicators: indicatorResults,
      status: avgCoverage >= 80 ? "compliant" : avgCoverage >= 50 ? "partial" : "gap"
    });
  }

  const overallScore = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

  return {
    framework: "NAAC",
    overallScore,
    criteria: criteriaResults,
    evidenceKeysFound: availableKeys.size,
    summary: {
      compliant: criteriaResults.filter(c => c.status === "compliant").length,
      partial:   criteriaResults.filter(c => c.status === "partial").length,
      gaps:      criteriaResults.filter(c => c.status === "gap").length,
    }
  };
}

/**
 * Computes NIRF readiness for an institution.
 */
async function computeNIRFReadiness(instituteId) {
  const availableKeys = await getInstitutionalEvidenceKeys(instituteId);
  let totalScore = 0;
  const paramResults = [];

  for (const param of NIRF_PARAMS.parameters) {
    let paramCoverage = 0;
    const subResults = [];

    for (const sub of param.subParameters) {
      const { coverage, missing } = scoreCriterion(sub.evidenceKeys, availableKeys);
      paramCoverage += coverage;
      subResults.push({ id: sub.id, name: sub.name, coverage, missing });
    }

    const avgCoverage = param.subParameters.length > 0
      ? Math.round(paramCoverage / param.subParameters.length) : 0;
    const weighted = (avgCoverage / 100) * param.weight;
    totalScore += weighted;

    paramResults.push({
      id: param.id,
      name: param.name,
      weight: param.weight,
      color: param.color,
      readinessScore: avgCoverage,
      subParameters: subResults,
      status: avgCoverage >= 70 ? "compliant" : avgCoverage >= 40 ? "partial" : "gap"
    });
  }

  const overallScore = Math.round(totalScore);

  return {
    framework: "NIRF",
    overallScore,
    parameters: paramResults,
    evidenceKeysFound: availableKeys.size,
    summary: {
      compliant: paramResults.filter(p => p.status === "compliant").length,
      partial:   paramResults.filter(p => p.status === "partial").length,
      gaps:      paramResults.filter(p => p.status === "gap").length,
    }
  };
}

/**
 * Computes NBA readiness for an institution.
 */
async function computeNBAReadiness(instituteId) {
  const availableKeys = await getInstitutionalEvidenceKeys(instituteId);
  let totalScore  = 0;
  let maxScore    = 0;
  const results   = [];

  for (const criterion of NBA_CRITERIA.criteria) {
    const { coverage, missing } = scoreCriterion(criterion.evidenceKeys, availableKeys);
    const weighted = (coverage / 100) * criterion.weight;
    totalScore += weighted;
    maxScore   += criterion.weight;

    results.push({
      id: criterion.id,
      name: criterion.name,
      weight: criterion.weight,
      color: criterion.color,
      readinessScore: coverage,
      missing,
      status: coverage >= 75 ? "compliant" : coverage >= 45 ? "partial" : "gap"
    });
  }

  const overallScore = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

  return {
    framework: "NBA",
    overallScore,
    criteria: results,
    evidenceKeysFound: availableKeys.size,
    summary: {
      compliant: results.filter(c => c.status === "compliant").length,
      partial:   results.filter(c => c.status === "partial").length,
      gaps:      results.filter(c => c.status === "gap").length,
    }
  };
}

/**
 * Master function: compute readiness for all frameworks.
 */
async function computeAllFrameworks(instituteId) {
  const [naac, nirf, nba] = await Promise.all([
    computeNAACReadiness(instituteId),
    computeNIRFReadiness(instituteId),
    computeNBAReadiness(instituteId),
  ]);

  return { naac, nirf, nba };
}

/**
 * Compute readiness for a specific framework.
 */
async function computeFrameworkReadiness(instituteId, framework) {
  const fw = framework.toLowerCase();
  if (fw === "naac") return computeNAACReadiness(instituteId);
  if (fw === "nirf") return computeNIRFReadiness(instituteId);
  if (fw === "nba")  return computeNBAReadiness(instituteId);
  throw new Error(`Unknown framework: ${framework}`);
}

module.exports = {
  computeAllFrameworks,
  computeFrameworkReadiness,
  computeNAACReadiness,
  computeNIRFReadiness,
  computeNBAReadiness,
};
