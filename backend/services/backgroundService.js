/**
 * services/backgroundService.js — Scheduled background intelligence.
 *
 * Runs non-destructive analysis tasks at intervals:
 *  - Duplicate record detection
 *  - Missing information scanning
 *  - Stale record flagging
 *  - Analytics cache refresh
 *
 * Findings are written to BackgroundInsight collection.
 * Never modifies user data automatically.
 */

const BackgroundInsight = require("../models/BackgroundInsight");
const KnowledgeRecord  = require("../models/KnowledgeRecord");
const { User }         = require("../models/User");
const AssignedModule   = require("../models/AssignedModule");
const cache            = require("../config/cache");

let _interval = null;
const SCAN_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes

/**
 * Scan for duplicate knowledge records within an institute.
 */
async function scanDuplicates() {
  try {
    const duplicates = await KnowledgeRecord.aggregate([
      { $match: { isArchived: { $ne: true } } },
      { $group: {
        _id: { instituteId: "$instituteId", standardKey: "$standardKey", value: "$value" },
        count: { $sum: 1 },
        ids: { $push: "$_id" },
      }},
      { $match: { count: { $gt: 1 } } },
      { $limit: 50 },
    ]);

    for (const dup of duplicates) {
      const existing = await BackgroundInsight.findOne({
        type: "duplicate_record",
        status: "open",
        "metadata.standardKey": dup._id.standardKey,
        "metadata.value": dup._id.value,
        instituteId: dup._id.instituteId || "",
      }).lean();

      if (!existing) {
        await BackgroundInsight.create({
          instituteId: dup._id.instituteId || "",
          type: "duplicate_record",
          severity: "warning",
          title: `Duplicate: "${dup._id.standardKey}"`,
          description: `Found ${dup.count} duplicate entries for "${dup._id.standardKey}" = "${dup._id.value}".`,
          metadata: {
            standardKey: dup._id.standardKey,
            value: dup._id.value,
            count: dup.count,
            recordIds: dup.ids.map(id => id.toString()),
          },
        });
      }
    }

    if (duplicates.length > 0) {
      console.log("[BackgroundService] Found %d duplicate clusters", duplicates.length);
    }
  } catch (err) {
    console.error("[BackgroundService] Duplicate scan error:", err.message);
  }
}

/**
 * Scan for incomplete user profiles.
 */
async function scanIncompleteProfiles() {
  try {
    const requiredFields = ["department", "designation", "phone"];
    const users = await User.find({
      role: { $in: ["faculty", "student"] },
    }).select("_id username instituteName department designation phone").lean();

    let found = 0;
    for (const user of users) {
      const missing = requiredFields.filter(f => !user[f] || String(user[f]).trim() === "");
      if (missing.length === 0) continue;

      const existing = await BackgroundInsight.findOne({
        type: "profile_incomplete",
        status: "open",
        userId: user._id.toString(),
      }).lean();

      if (!existing) {
        await BackgroundInsight.create({
          instituteId: user.instituteName || "",
          userId: user._id.toString(),
          type: "profile_incomplete",
          severity: "info",
          title: `Incomplete profile: ${user.username}`,
          description: `Missing fields: ${missing.join(", ")}`,
          metadata: { username: user.username, missingFields: missing },
        });
        found++;
      }
    }

    if (found > 0) {
      console.log("[BackgroundService] Found %d incomplete profiles", found);
    }
  } catch (err) {
    console.error("[BackgroundService] Profile scan error:", err.message);
  }
}

/**
 * Scan for stale assigned modules (in_progress but untouched for 14+ days).
 */
async function scanStaleModules() {
  try {
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const stale = await AssignedModule.find({
      status: "in_progress",
      updatedAt: { $lt: twoWeeksAgo },
    }).select("userId instituteId moduleName").lean();

    for (const mod of stale) {
      const existing = await BackgroundInsight.findOne({
        type: "stale_record",
        status: "open",
        "metadata.moduleId": mod._id.toString(),
      }).lean();

      if (!existing) {
        await BackgroundInsight.create({
          instituteId: mod.instituteId || "",
          userId: mod.userId || "",
          type: "stale_record",
          severity: "warning",
          title: `Stale module: ${mod.moduleName}`,
          description: `This module has been in progress for over 2 weeks without updates.`,
          metadata: { moduleId: mod._id.toString(), moduleName: mod.moduleName },
        });
      }
    }
  } catch (err) {
    console.error("[BackgroundService] Stale module scan error:", err.message);
  }
}

/**
 * Run all background scans.
 */
async function runAllScans() {
  console.log("[BackgroundService] Running scheduled scans...");
  await scanDuplicates();
  await scanIncompleteProfiles();
  await scanStaleModules();
  // Refresh enterprise stats cache
  cache.invalidatePrefix("enterprise_stats_");
  cache.invalidatePrefix("suggestions_");
  console.log("[BackgroundService] Scans complete.");
}

/**
 * Start the background intelligence service.
 */
function startBackgroundService() {
  if (_interval) return;
  console.log("[BackgroundService] Started (interval: %dms)", SCAN_INTERVAL_MS);
  // Run first scan after 30s to let DB warm up
  setTimeout(() => {
    runAllScans();
    _interval = setInterval(runAllScans, SCAN_INTERVAL_MS);
  }, 30000);
}

/**
 * Stop the background intelligence service.
 */
function stopBackgroundService() {
  if (_interval) {
    clearInterval(_interval);
    _interval = null;
    console.log("[BackgroundService] Stopped");
  }
}

module.exports = { startBackgroundService, stopBackgroundService, runAllScans };
