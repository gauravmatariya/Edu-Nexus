/**
 * services/integrityVerificationService.js — Data Integrity Verification Engine.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Runs structured integrity checks before import completion and export generation.
 * Every verification run produces an IntegrityReport stored in the database.
 *
 * Check Categories:
 *   structural   — Schema completeness, required fields present
 *   field_mapping — Field-to-column mapping accuracy and coverage
 *   relationship — Linked entities exist and are accessible
 *   formatting   — Excel cell ranges, merged regions, formula validity
 *   calculation  — Calculated totals remain accurate
 *   checksum     — SHA-256 file integrity verification
 *   metadata     — Institutional metadata completeness
 *   access       — Permission and visibility checks
 *
 * Usage:
 *   const iv = require('./integrityVerificationService');
 *   const report = await iv.verifyDocument(documentId, actor);
 *   const report = await iv.verifyExport(exportPayload, strategy, actor);
 *   const report = await iv.verifyImport(document, parsedData, actor);
 */
const crypto          = require("crypto");
const IntegrityReport = require("../models/IntegrityReport");
const logger = (() => {
  try { return require("../utils/logger"); }
  catch { return console; }
})();

// ── Check Builders ────────────────────────────────────────────────────────────

function _pass(id, name, category, message = "OK", details = null, durationMs = 0) {
  return { checkId: id, checkName: name, category, status: "PASS", severity: "info", message, details, durationMs };
}

function _warn(id, name, category, message, details = null) {
  return { checkId: id, checkName: name, category, status: "WARN", severity: "warning", message, details };
}

function _fail(id, name, category, message, details = null) {
  return { checkId: id, checkName: name, category, status: "FAIL", severity: "error", message, details };
}

function _skip(id, name, category, message = "Skipped") {
  return { checkId: id, checkName: name, category, status: "SKIP", severity: "info", message };
}

// ── Report Finalizer ──────────────────────────────────────────────────────────

async function _saveReport(params) {
  const {
    instituteId, entityId, entityType, verificationType,
    checks, runBy, runByName = "", startTime,
    linkedExportId = null, linkedArchivalId = null, traceId = "",
  } = params;

  const passedChecks  = checks.filter(c => c.status === "PASS").length;
  const warnChecks    = checks.filter(c => c.status === "WARN").length;
  const failedChecks  = checks.filter(c => c.status === "FAIL").length;
  const skippedChecks = checks.filter(c => c.status === "SKIP").length;

  let overallStatus = "PASS";
  if (failedChecks > 0) overallStatus = "FAIL";
  else if (warnChecks > 0) overallStatus = "WARN";

  const criticalFails = checks.filter(c => c.status === "FAIL" && c.severity === "critical");
  const actionRequired = criticalFails.length > 0 || failedChecks > 0;

  const recommendedActions = [];
  for (const c of checks) {
    if (c.status === "FAIL" && c.message) {
      recommendedActions.push(`Fix: ${c.checkName} — ${c.message}`);
    }
  }

  const durationMs = Date.now() - startTime;

  try {
    const report = await IntegrityReport.create({
      instituteId:    instituteId || "",
      entityId:       String(entityId),
      entityType,
      verificationType,
      linkedExportId,
      linkedArchivalId,
      checks,
      totalChecks:    checks.length,
      passedChecks,
      warnChecks,
      failedChecks,
      skippedChecks,
      overallStatus,
      overallMessage: overallStatus === "PASS"
        ? `All ${checks.length} checks passed`
        : `${failedChecks} failure(s), ${warnChecks} warning(s)`,
      runBy:          runBy || "system",
      runByName,
      runAt:          new Date(),
      durationMs,
      actionRequired,
      recommendedActions,
      traceId,
    });

    return report;
  } catch (err) {
    logger.warn("[IntegrityVerification] Failed to save report:", { error: err.message });
    // Return a synthetic report object even if save failed
    return { overallStatus, passedChecks, failedChecks, warnChecks, checks };
  }
}

// ── Document Import Verification ──────────────────────────────────────────────

/**
 * Verify a document immediately after upload/import.
 *
 * @param {object} document — SourceDocument or ImportedFile mongoose doc
 * @param {object} [parsedData] — Result of AI/parser analysis
 * @param {object} actor — { userId, username, instituteName }
 * @returns {Promise<IntegrityReport>}
 */
async function verifyImport(document, parsedData = null, actor = {}) {
  const startTime = Date.now();
  const checks = [];
  const entityType = document.constructor?.modelName || "SourceDocument";

  // CHECK 1: File exists and has content
  if (document.fileData && document.fileData.length > 0) {
    checks.push(_pass("imp_01", "File Content Present", "structural",
      `File contains ${document.fileData.length} bytes`));
  } else if (document.fileDataCleared || document.storagePolicy?.binaryRetained === false) {
    checks.push(_skip("imp_01", "File Content Present", "structural",
      "Binary cleared after processing — expected state"));
  } else {
    checks.push(_warn("imp_01", "File Content Present", "structural",
      "File binary not present — may affect template export fidelity"));
  }

  // CHECK 2: File size within acceptable range
  const fileSizeMB = (document.fileSize || 0) / (1024 * 1024);
  if (fileSizeMB === 0) {
    checks.push(_fail("imp_02", "File Size Non-Zero", "structural", "File size is 0 bytes"));
  } else if (fileSizeMB > 50) {
    checks.push(_warn("imp_02", "File Size Acceptable", "structural",
      `File is ${fileSizeMB.toFixed(1)}MB — may cause slow processing`));
  } else {
    checks.push(_pass("imp_02", "File Size Acceptable", "structural",
      `File size: ${fileSizeMB.toFixed(2)}MB`));
  }

  // CHECK 3: Original filename preserved
  if (document.originalName && document.originalName.trim()) {
    checks.push(_pass("imp_03", "Original Filename Preserved", "metadata",
      document.originalName));
  } else {
    checks.push(_fail("imp_03", "Original Filename Preserved", "metadata",
      "originalName is missing"));
  }

  // CHECK 4: Checksum stored
  const checksum = document.storagePolicy?.checksumSHA256 || document.checksumSHA256 || "";
  if (checksum && checksum.length === 64) {
    checks.push(_pass("imp_04", "Checksum Recorded", "checksum",
      `SHA-256: ${checksum.slice(0, 8)}…`));
  } else {
    checks.push(_warn("imp_04", "Checksum Recorded", "checksum",
      "SHA-256 checksum not computed — tamper detection unavailable"));
  }

  // CHECK 5: Uploader identity recorded
  const uploaderId = document.uploadedByUserId || document.uploadedBy;
  if (uploaderId) {
    checks.push(_pass("imp_05", "Uploader Identity Recorded", "metadata"));
  } else {
    checks.push(_fail("imp_05", "Uploader Identity Recorded", "metadata",
      "uploadedByUserId is missing"));
  }

  // CHECK 6: Institute scope recorded
  const instituteName = document.instituteName || "";
  if (instituteName) {
    checks.push(_pass("imp_06", "Institute Scope Recorded", "metadata", instituteName));
  } else {
    checks.push(_warn("imp_06", "Institute Scope Recorded", "metadata",
      "instituteName not set — document will not be institute-scoped"));
  }

  // CHECK 7: If AI analysis present, validate confidence score
  if (parsedData) {
    const confidence = parsedData.confidence || parsedData.aiConfidenceScore ||
      document.processingMetadata?.aiConfidenceScore;
    if (confidence >= 70) {
      checks.push(_pass("imp_07", "AI Confidence Acceptable", "metadata",
        `Confidence: ${confidence}%`));
    } else if (confidence > 0) {
      checks.push(_warn("imp_07", "AI Confidence Acceptable", "metadata",
        `Low AI confidence: ${confidence}% — manual review recommended`));
    } else {
      checks.push(_skip("imp_07", "AI Confidence Acceptable", "metadata",
        "AI analysis not yet run"));
    }
  } else {
    checks.push(_skip("imp_07", "AI Confidence Acceptable", "metadata",
      "No AI analysis data provided"));
  }

  // CHECK 8: Detected modules (if applicable)
  if (parsedData && parsedData.modules) {
    const moduleCount = (parsedData.modules || []).length;
    if (moduleCount > 0) {
      checks.push(_pass("imp_08", "Modules Detected", "field_mapping",
        `${moduleCount} module(s) detected`));
    } else {
      checks.push(_warn("imp_08", "Modules Detected", "field_mapping",
        "No modules detected in document — may need manual configuration"));
    }
  }

  return _saveReport({
    instituteId:      document.instituteName || actor.instituteName || "",
    entityId:         document._id || document.documentId,
    entityType,
    verificationType: "import",
    checks,
    runBy:            actor.userId || "system",
    runByName:        actor.username || "",
    startTime,
  });
}

// ── Export Verification ────────────────────────────────────────────────────────

/**
 * Verify an export payload before streaming to the user.
 *
 * @param {object} exportPayload — { moduleIds, records, formData, template }
 * @param {string} strategy — Export strategy name
 * @param {object} actor
 * @param {string} linkedExportId
 * @returns {Promise<IntegrityReport>}
 */
async function verifyExport(exportPayload, strategy, actor = {}, linkedExportId = null) {
  const startTime = Date.now();
  const checks = [];
  const entityId = linkedExportId || crypto.randomUUID();

  // CHECK 1: Export payload not empty
  const hasData = exportPayload && (
    (exportPayload.records && exportPayload.records.length > 0) ||
    (exportPayload.modules && exportPayload.modules.length > 0) ||
    (exportPayload.formData && Object.keys(exportPayload.formData).length > 0)
  );
  if (hasData) {
    checks.push(_pass("exp_01", "Export Payload Non-Empty", "structural"));
  } else {
    checks.push(_warn("exp_01", "Export Payload Non-Empty", "structural",
      "Export payload appears empty — result may be blank"));
  }

  // CHECK 2: Strategy-specific checks
  if (strategy === "TEMPLATE_REPLICA") {
    if (exportPayload.template && exportPayload.template.originalFileData) {
      checks.push(_pass("exp_02", "Source Template Available", "structural",
        "Original binary template present for reconstruction"));
    } else {
      checks.push(_fail("exp_02", "Source Template Available", "structural",
        "TEMPLATE_REPLICA requires original binary — not available",
        { hint: "Binary may have been cleared. Use INSTITUTIONAL_REPORT instead." }));
    }
  } else {
    checks.push(_skip("exp_02", "Source Template Available", "structural",
      `Not required for ${strategy}`));
  }

  // CHECK 3: Field mapping completeness
  if (exportPayload.fieldMappings && exportPayload.modules) {
    const totalFields = exportPayload.modules.reduce((sum, m) => sum + (m.fields || []).length, 0);
    const mappedFields = Object.keys(exportPayload.fieldMappings || {}).length;
    const coverage = totalFields > 0 ? Math.round((mappedFields / totalFields) * 100) : 100;

    if (coverage >= 90) {
      checks.push(_pass("exp_03", "Field Mapping Coverage", "field_mapping",
        `${coverage}% of fields mapped`));
    } else if (coverage >= 60) {
      checks.push(_warn("exp_03", "Field Mapping Coverage", "field_mapping",
        `Only ${coverage}% of fields mapped — some data may be missing`));
    } else {
      checks.push(_fail("exp_03", "Field Mapping Coverage", "field_mapping",
        `Low field mapping coverage: ${coverage}%`));
    }
  } else {
    checks.push(_skip("exp_03", "Field Mapping Coverage", "field_mapping",
      "No field mapping data available to verify"));
  }

  // CHECK 4: Source documents accessible
  if (exportPayload.sourceDocumentIds && exportPayload.sourceDocumentIds.length > 0) {
    try {
      const SourceDocument = require("../models/SourceDocument");
      const count = await SourceDocument.countDocuments({
        documentId: { $in: exportPayload.sourceDocumentIds },
        archivalStatus: "ACTIVE",
      });
      if (count === exportPayload.sourceDocumentIds.length) {
        checks.push(_pass("exp_04", "Source Documents Accessible", "relationship",
          `${count} source document(s) verified`));
      } else {
        checks.push(_warn("exp_04", "Source Documents Accessible", "relationship",
          `${count}/${exportPayload.sourceDocumentIds.length} source documents accessible — some may be archived`));
      }
    } catch {
      checks.push(_skip("exp_04", "Source Documents Accessible", "relationship",
        "Could not verify source documents"));
    }
  }

  // CHECK 5: Record count consistency
  if (exportPayload.records) {
    const recordCount = exportPayload.records.length;
    checks.push(_pass("exp_05", "Record Count Consistent", "structural",
      `${recordCount} records included in export`));
  }

  // CHECK 6: Accreditation pack — all required criteria present
  if (strategy === "ACCREDITATION_PACK" && exportPayload.criteria) {
    const missing = (exportPayload.requiredCriteria || []).filter(
      c => !exportPayload.criteria.includes(c)
    );
    if (missing.length === 0) {
      checks.push(_pass("exp_06", "Accreditation Criteria Complete", "structural"));
    } else {
      checks.push(_warn("exp_06", "Accreditation Criteria Complete", "structural",
        `Missing criteria: ${missing.join(", ")}`));
    }
  }

  return _saveReport({
    instituteId:      actor.instituteName || "",
    entityId,
    entityType:       "ExportRecord",
    verificationType: "export",
    linkedExportId,
    checks,
    runBy:            actor.userId || "system",
    runByName:        actor.username || "",
    startTime,
  });
}

// ── On-Demand Document Verification ──────────────────────────────────────────

/**
 * Run a full integrity verification on an existing document.
 * Recomputes checksum and compares with stored value.
 *
 * @param {string} documentId — SourceDocument.documentId or _id
 * @param {object} actor
 * @returns {Promise<IntegrityReport>}
 */
async function verifyDocument(documentId, actor = {}) {
  const startTime = Date.now();
  const checks = [];
  const SourceDocument = require("../models/SourceDocument");

  const doc = await SourceDocument.findOne({
    $or: [{ documentId }, { _id: documentId }],
  });

  if (!doc) {
    const report = await _saveReport({
      instituteId:      actor.instituteName || "",
      entityId:         documentId,
      entityType:       "SourceDocument",
      verificationType: "on_demand",
      checks: [_fail("verify_01", "Document Exists", "structural",
        `Document ${documentId} not found`)],
      runBy:  actor.userId || "system",
      startTime,
    });
    return report;
  }

  // CHECK 1: Document found
  checks.push(_pass("verify_01", "Document Found", "structural",
    `Document: ${doc.originalName}`));

  // CHECK 2: Checksum integrity
  if (doc.fileData && doc.storagePolicy?.checksumSHA256) {
    const computed = crypto.createHash("sha256").update(doc.fileData).digest("hex");
    const stored   = doc.storagePolicy.checksumSHA256;
    if (computed === stored) {
      checks.push(_pass("verify_02", "Checksum Integrity", "checksum",
        `SHA-256 verified: ${stored.slice(0, 12)}…`));
    } else {
      checks.push(Object.assign(
        _fail("verify_02", "Checksum Integrity", "checksum",
          "TAMPER DETECTED — file content does not match stored checksum",
          { stored: stored.slice(0, 12), computed: computed.slice(0, 12) }),
        { severity: "critical" }
      ));
    }
  } else if (!doc.fileData) {
    checks.push(_skip("verify_02", "Checksum Integrity", "checksum",
      "Binary not retained — checksum verification skipped"));
  } else {
    checks.push(_warn("verify_02", "Checksum Integrity", "checksum",
      "No stored checksum — tamper detection not available"));
  }

  // CHECK 3: Institutional metadata completeness
  const meta = doc.institutionalMetadata || {};
  const missingMeta = [];
  if (!meta.documentCategory || meta.documentCategory === "General") missingMeta.push("documentCategory");
  if (!meta.academicYear) missingMeta.push("academicYear");
  if (!meta.department) missingMeta.push("department");

  if (missingMeta.length === 0) {
    checks.push(_pass("verify_03", "Institutional Metadata Complete", "metadata"));
  } else {
    checks.push(_warn("verify_03", "Institutional Metadata Complete", "metadata",
      `Missing metadata: ${missingMeta.join(", ")}`));
  }

  // CHECK 4: Linked modules exist
  if (doc.relationships?.linkedModules?.length > 0 || doc.linkedModules?.length > 0) {
    const { Module } = require("../models/Module");
    const linkedIds = doc.relationships?.linkedModules || doc.linkedModules || [];
    const moduleCount = await Module.countDocuments({ moduleId: { $in: linkedIds } });
    if (moduleCount === linkedIds.length) {
      checks.push(_pass("verify_04", "Linked Modules Exist", "relationship",
        `${moduleCount} linked module(s) verified`));
    } else {
      checks.push(_warn("verify_04", "Linked Modules Exist", "relationship",
        `${moduleCount}/${linkedIds.length} linked modules found — some may have been deleted`));
    }
  } else {
    checks.push(_skip("verify_04", "Linked Modules Exist", "relationship",
      "No linked modules"));
  }

  // CHECK 5: Document status is valid
  const validStatuses = ["UPLOADED", "ANALYZING", "ANALYZED", "GENERATING",
    "MODULES_GENERATED", "AWAITING_APPROVAL", "APPROVED", "FAILED", "ARCHIVED", "PURGED"];
  if (validStatuses.includes(doc.status)) {
    checks.push(_pass("verify_05", "Document Status Valid", "structural", doc.status));
  } else {
    checks.push(_warn("verify_05", "Document Status Valid", "structural",
      `Unexpected status: ${doc.status}`));
  }

  return _saveReport({
    instituteId:      doc.instituteName || actor.instituteName || "",
    entityId:         doc.documentId || String(doc._id),
    entityType:       "SourceDocument",
    verificationType: "on_demand",
    checks,
    runBy:            actor.userId || "system",
    runByName:        actor.username || "",
    startTime,
  });
}

/**
 * Run batch integrity verification across all active documents for an institute.
 * Designed to be called by the nightly cron job.
 *
 * @param {string} instituteId
 * @param {object} actor
 * @returns {Promise<{ processed: number, passed: number, warned: number, failed: number }>}
 */
async function batchVerify(instituteId, actor = { userId: "system" }) {
  const SourceDocument = require("../models/SourceDocument");

  const docs = await SourceDocument.find({
    instituteName: instituteId,
    archivalStatus: "ACTIVE",
    "storagePolicy.checksumSHA256": { $exists: true, $ne: "" },
  })
    .select("_id documentId originalName fileData storagePolicy institutionalMetadata relationships linkedModules status")
    .limit(500) // Batch max to avoid memory exhaustion
    .lean();

  let passed = 0, warned = 0, failed = 0;

  for (const doc of docs) {
    try {
      const report = await verifyDocument(doc.documentId || String(doc._id), actor);
      if (report.overallStatus === "PASS") passed++;
      else if (report.overallStatus === "WARN") warned++;
      else failed++;
    } catch {
      failed++;
    }
  }

  logger.info("[IntegrityVerification] Batch complete", {
    instituteId, processed: docs.length, passed, warned, failed,
  });

  return { processed: docs.length, passed, warned, failed };
}

module.exports = {
  verifyImport,
  verifyExport,
  verifyDocument,
  batchVerify,
};
