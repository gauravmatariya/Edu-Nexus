/**
 * services/binAutoPurge.js — Smart Recycle Bin Auto-Purge Engine
 *
 * Runs nightly at 02:30 AM (via node-cron).
 *
 * For each bin entry that has been in the Recycle Bin for ≥ BIN_EXPIRY_DAYS
 * (default: 15), this engine evaluates every module's ActivityRecords:
 *
 *   BLANK records   — all form fields are empty / whitespace → PURGE
 *   DUPLICATE records — a matching live record exists (via DuplicateDetector) → PURGE
 *   USEFUL records  — non-blank, unique, contains knowledge value → KEEP
 *
 * Module-level decision:
 *   • All records PURGE-worthy → module permanently deleted
 *   • Module has 0 records     → module permanently deleted
 *   • Module has ≥1 USEFUL records → module is KEPT (bin entry stays SOFT_DELETED)
 *
 * Bin-entry-level decision:
 *   • All modules purged  → bin entry marked PERMANENTLY_DELETED
 *   • ≥1 module kept      → bin entry stays SOFT_DELETED (updated name notes partial purge)
 *
 * Safety guarantees:
 *   - Never purges if duplicateDetector.shouldPermanentlyDelete = false  (fuzzy only)
 *   - Never purges based on fuzzy similarity alone
 *   - Never touches entries < BIN_EXPIRY_DAYS old
 *   - Entire job is wrapped in try/catch — never crashes the server
 */

"use strict";

const cron          = require("node-cron");
const mongoose      = require("mongoose");
const CollectionBin = require("../models/CollectionBin");
const { Module }    = require("../models/Module");
const ActivityRecord = require("../models/ActivityRecord");
const { checkDuplicate } = require("./duplicateDetector");
const logger        = require("../utils/logger");

// ── Config ─────────────────────────────────────────────────────────────────
const BIN_EXPIRY_DAYS = 15;        // Days before eligibility for auto-purge
const BATCH_SIZE      = 20;        // Bin entries processed per run
const RECORD_BATCH    = 200;       // Max ActivityRecords per module to check

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Returns true if ALL non-system fields in a formFields object are
 * null, undefined, or empty string.
 */
function isRecordBlank(formFields) {
  if (!formFields || typeof formFields !== "object") return true;
  const vals = Object.entries(formFields).filter(([k]) => !k.startsWith("_"));
  if (vals.length === 0) return true;
  return vals.every(([, v]) =>
    v === null || v === undefined || String(v).trim() === ""
  );
}

/**
 * Compute AI knowledge value score for a record.
 * Score > 0 means the record has at least some meaningful content.
 *
 * Criteria (each adds to score):
 *  +2 per non-empty text field > 5 chars
 *  +1 per non-empty numeric/date field
 *  +3 if the record has a file/proof document field
 *
 * Threshold: score >= USEFUL_THRESHOLD → record is worth keeping.
 */
const USEFUL_THRESHOLD = 3;

function computeKnowledgeScore(formFields) {
  if (!formFields) return 0;
  let score = 0;
  for (const [key, val] of Object.entries(formFields)) {
    if (key.startsWith("_") || val === null || val === undefined) continue;
    const s = String(val).trim();
    if (s === "") continue;

    const keyLower = key.toLowerCase();
    // Proof/document fields are high value
    if (keyLower.includes("proof") || keyLower.includes("document") || keyLower.includes("file") || keyLower.includes("url") || keyLower.includes("link")) {
      score += 3;
    } else if (s.length > 5) {
      score += 2;
    } else {
      score += 1;
    }
  }
  return score;
}

/**
 * Decide whether a single ActivityRecord should be purged.
 *
 * Returns { shouldPurge: boolean, reason: string }
 */
async function evaluateRecord(record, instituteId) {
  const formFields = record.formFields || {};

  // 1. Blank check — fastest
  if (isRecordBlank(formFields)) {
    return { shouldPurge: true, reason: "blank_record" };
  }

  // 2. AI knowledge score check — if too low, not worth keeping
  const knowledgeScore = computeKnowledgeScore(formFields);
  if (knowledgeScore < USEFUL_THRESHOLD) {
    return { shouldPurge: true, reason: "low_knowledge_value" };
  }

  // 3. Duplicate check against live records
  try {
    const dupResult = await checkDuplicate({
      record,
      instituteId: instituteId || record.instituteId || "",
      excludeId:   record._id,
    });

    if (dupResult.shouldPermanentlyDelete) {
      return { shouldPurge: true, reason: `duplicate:${dupResult.confidence}:${dupResult.matchedRecordId}` };
    }
  } catch (dupErr) {
    // Non-fatal — if duplicate check fails, keep the record safe
    logger.warn("[BinAutoPurge] Duplicate check error (keeping record safe)", { err: dupErr.message });
  }

  // 4. Record passed all checks → it is useful, keep it
  return { shouldPurge: false, reason: "useful_record" };
}

// ── Core purge logic ───────────────────────────────────────────────────────

async function purgeBinEntry(binEntry) {
  const binId       = binEntry.binId;
  const instName    = binEntry.instituteName || "";
  const moduleIds   = binEntry.moduleIds     || [];

  logger.info(`[BinAutoPurge] Processing bin entry: ${binId} | "${binEntry.name}" | ${moduleIds.length} modules`);

  let keptModuleIds   = [];
  let purgedModules   = 0;

  for (const moduleId of moduleIds) {
    // Load the soft-deleted module
    const mod = await Module.findOne({ moduleId, binId }).lean();
    if (!mod) {
      // Module already gone — count as purged
      purgedModules++;
      continue;
    }

    // Load its activity records (batch capped)
    const records = await ActivityRecord.find({ moduleId, binId })
      .limit(RECORD_BATCH)
      .lean();

    if (records.length === 0) {
      // No records → module is worthless, purge it
      logger.info(`[BinAutoPurge] Module "${mod.name}" (${moduleId}) has 0 records → purge`);
      await Module.findOneAndDelete({ moduleId, binId });
      await ActivityRecord.deleteMany({ moduleId, binId });
      purgedModules++;
      continue;
    }

    // Evaluate each record
    const evaluations = await Promise.all(
      records.map(r => evaluateRecord(r, instName))
    );

    const usefulCount  = evaluations.filter(e => !e.shouldPurge).length;
    const purgeCount   = evaluations.filter(e => e.shouldPurge).length;

    if (usefulCount > 0) {
      // Has useful records → keep module in bin
      logger.info(`[BinAutoPurge] Module "${mod.name}" (${moduleId}): ${usefulCount} useful, ${purgeCount} to purge → KEEP MODULE`);
      // Purge only the worthless records
      for (let i = 0; i < records.length; i++) {
        if (evaluations[i].shouldPurge) {
          await ActivityRecord.findByIdAndDelete(records[i]._id);
        }
      }
      keptModuleIds.push(moduleId);
    } else {
      // ALL records are worthless → purge the whole module
      logger.info(`[BinAutoPurge] Module "${mod.name}" (${moduleId}): all ${records.length} records worthless → PURGE MODULE`);
      await ActivityRecord.deleteMany({ moduleId, binId });
      await Module.findOneAndDelete({ moduleId, binId });
      purgedModules++;
    }
  }

  // ── Bin-entry-level decision ───────────────────────────────────────────
  if (keptModuleIds.length === 0) {
    // Every module in this entry was purged → permanently delete the bin entry
    // (and the original bundle document)
    const Bundle = require("../models/Bundle");
    await Bundle.findByIdAndDelete(binEntry.originalBundleId).catch(() => {});

    // Purge associated templates and assignments
    try {
      const ModuleTemplate = require("../models/ModuleTemplate");
      await ModuleTemplate.deleteMany({ binId });
    } catch (_) {}
    try {
      const AssignedModule = require("../models/AssignedModule");
      await AssignedModule.deleteMany({ binId });
    } catch (_) {}

    binEntry.status               = "PERMANENTLY_DELETED";
    binEntry.permanentlyDeletedAt = new Date();
    binEntry.permanentlyDeletedBy = "auto_purge";
    await binEntry.save();

    logger.info(`[BinAutoPurge] ✅ Bin entry ${binId} FULLY PURGED (${purgedModules} modules removed)`);
  } else {
    // Some modules survived — update the bin entry to reflect what remains
    binEntry.moduleIds   = keptModuleIds;
    binEntry.moduleCount = keptModuleIds.length;
    // Update the name to inform admin that partial purge happened
    if (!binEntry.name.includes("[Partial]")) {
      binEntry.name = `[Partial] ${binEntry.name}`;
    }
    // Reset the expiry so it doesn't get re-checked immediately
    binEntry.expiresAt = new Date(Date.now() + BIN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
    await binEntry.save();

    logger.info(
      `[BinAutoPurge] ⚡ Bin entry ${binId} PARTIALLY PURGED: ${purgedModules} modules purged, ${keptModuleIds.length} modules KEPT (have useful data)`
    );
  }
}

// ── Main job function ──────────────────────────────────────────────────────

async function runBinAutoPurge() {
  logger.info("[BinAutoPurge] === Nightly Smart Auto-Purge Started ===");
  const startTime = Date.now();

  try {
    const cutoffDate = new Date(Date.now() - BIN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

    // Find expired bin entries (soft-deleted and older than 15 days)
    const expiredEntries = await CollectionBin.find({
      status:    "SOFT_DELETED",
      deletedAt: { $lte: cutoffDate },
    })
      .sort({ deletedAt: 1 }) // Oldest first
      .limit(BATCH_SIZE)
      .lean(false); // Need Mongoose doc to call .save()

    if (expiredEntries.length === 0) {
      logger.info("[BinAutoPurge] No expired bin entries found. Job complete.");
      return;
    }

    logger.info(`[BinAutoPurge] Found ${expiredEntries.length} expired bin entries to evaluate`);

    let totalPurged = 0;
    let totalKept   = 0;

    for (const binEntry of expiredEntries) {
      try {
        const beforeStatus = binEntry.status;
        await purgeBinEntry(binEntry);
        const afterStatus = binEntry.status;

        if (afterStatus === "PERMANENTLY_DELETED") {
          totalPurged++;
        } else {
          totalKept++;
        }
      } catch (entryErr) {
        // Non-fatal per-entry error — log and continue with others
        logger.error(`[BinAutoPurge] Error processing bin entry ${binEntry.binId}:`, { err: entryErr.message });
      }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logger.info(
      `[BinAutoPurge] === Auto-Purge Complete in ${elapsed}s | ${totalPurged} fully purged | ${totalKept} partially kept ===`
    );
  } catch (err) {
    logger.error("[BinAutoPurge] Fatal error in auto-purge job (non-crashing):", { err: err.message });
  }
}

// ── Scheduler ──────────────────────────────────────────────────────────────

let _cronJob = null;

/**
 * Schedule the bin auto-purge to run nightly at 02:30 AM.
 * Safe to call multiple times (idempotent).
 */
function scheduleBinAutoPurge() {
  if (_cronJob) return;

  // '30 2 * * *' = 02:30 every night
  _cronJob = cron.schedule("30 2 * * *", () => {
    runBinAutoPurge().catch(err => {
      logger.error("[BinAutoPurge] Uncaught error in scheduled run:", { err: err.message });
    });
  }, {
    timezone: "Asia/Kolkata", // IST
  });

  logger.info("[BinAutoPurge] Nightly auto-purge scheduled: 02:30 AM IST (every 15-day+ entries evaluated)");
}

function stopBinAutoPurge() {
  if (_cronJob) {
    _cronJob.stop();
    _cronJob = null;
    logger.info("[BinAutoPurge] Scheduler stopped.");
  }
}

module.exports = { scheduleBinAutoPurge, stopBinAutoPurge, runBinAutoPurge };
