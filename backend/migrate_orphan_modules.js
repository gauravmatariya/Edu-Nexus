/**
 * migrate_orphan_modules.js
 *
 * One-time migration script to clean up existing "orphaned" modules —
 * modules whose bundleId points to a Bundle document that no longer exists.
 *
 * These were created by the old deletion logic which deleted Bundles
 * but left modules in the DB with a now-stale bundleId, causing them
 * to appear in "Other Modules" in the Data Manager.
 *
 * USAGE:
 *   node migrate_orphan_modules.js [--dry-run] [--purge]
 *
 * Flags:
 *   --dry-run  Only report orphans — do NOT delete or move anything.
 *   --purge    Hard-delete orphan modules instead of moving to Recycle Bin.
 *              Default (no flag) = move orphans to Recycle Bin.
 *
 * SAFETY: This script is read-only unless run without --dry-run.
 *         Always run with --dry-run first to review what will be affected.
 */

require("dotenv").config();

const mongoose     = require("mongoose");
const { Module }   = require("./models/Module");
const Bundle       = require("./models/Bundle");
const CollectionBin = require("./models/CollectionBin");
const ActivityRecord = require("./models/ActivityRecord");

const args    = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const PURGE   = args.includes("--purge");

async function run() {
  console.log("========================================");
  console.log("  EduNexus — Orphan Module Migration");
  console.log("========================================");
  console.log(`Mode: ${DRY_RUN ? "DRY RUN (no changes)" : PURGE ? "PURGE (hard-delete)" : "MOVE TO BIN"}`);
  console.log("");

  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  console.log("[OK] Connected to MongoDB");

  // ── Step 1: Find all unique non-empty bundleIds in Module collection ─────────
  const moduleBundleIds = await Module.distinct("bundleId", { bundleId: { $exists: true, $ne: "" } });
  console.log(`[INFO] Total unique non-empty bundleIds in modules: ${moduleBundleIds.length}`);

  // ── Step 2: Cross-check which bundleIds have no matching Bundle document ─────
  const existingBundleIds = (
    await Bundle.find({ _id: { $in: moduleBundleIds.filter(id => mongoose.Types.ObjectId.isValid(id)) } })
      .select("_id").lean()
  ).map(b => b._id.toString());

  const orphanedBundleIds = moduleBundleIds.filter(
    bid => bid && mongoose.Types.ObjectId.isValid(bid) && !existingBundleIds.includes(bid)
  );

  console.log(`[INFO] Orphaned bundleIds (bundle deleted but modules remain): ${orphanedBundleIds.length}`);

  if (orphanedBundleIds.length === 0) {
    console.log("\n[CLEAN] No orphaned modules found. Data Manager is already clean.");
    await mongoose.disconnect();
    return;
  }

  // ── Step 3: Load all orphaned modules ───────────────────────────────────────
  let totalOrphans = 0;
  const report = [];

  for (const bundleId of orphanedBundleIds) {
    const orphanModules = await Module.find({ bundleId }).lean();
    totalOrphans += orphanModules.length;
    report.push({ bundleId, count: orphanModules.length, modules: orphanModules.map(m => m.name) });

    console.log(`  └─ bundleId=${bundleId}: ${orphanModules.length} orphan module(s): ${orphanModules.map(m => m.name).join(", ")}`);
  }

  console.log(`\n[SUMMARY] Total orphaned modules: ${totalOrphans}`);

  if (DRY_RUN) {
    console.log("\n[DRY RUN] No changes made. Re-run without --dry-run to apply cleanup.");
    await mongoose.disconnect();
    return;
  }

  // ── Step 4: Apply cleanup ────────────────────────────────────────────────────
  let binCreated = 0;
  let hardDeleted = 0;

  for (const { bundleId, modules: orphanModulesRaw } of report) {
    const orphanModules = await Module.find({ bundleId }).lean();

    if (PURGE) {
      // Hard-delete the orphan modules
      const ids = orphanModules.map(m => m.moduleId);
      await Module.deleteMany({ bundleId });
      // Also remove orphan activity records (optional cleanup)
      await ActivityRecord.deleteMany({ moduleName: { $in: orphanModules.map(m => m.name) } });
      console.log(`[PURGE] Hard-deleted ${ids.length} modules for bundleId=${bundleId}`);
      hardDeleted += ids.length;
    } else {
      // Move to Recycle Bin (soft delete)
      const moduleSnapshots = orphanModules.map(m => ({
        moduleId:         m.moduleId,
        immutableCollId:  m.immutableCollId || null,
        name:             m.name,
        icon:             m.icon || "📋",
        sheetSection:     m.sheetSection || m.name,
        fields:           m.fields || [],
        role_access:      m.role_access || ["faculty", "student"],
        instituteName:    m.instituteName || "",
        category:         m.category || "unknown",
        semanticTags:     m.semanticTags || [],
        hasTemplate:      m.hasTemplate || false,
        templateVersion:  m.templateVersion || 0,
        bundleId,
        version:          m.version || 1,
        sourceDocumentId: m.sourceDocumentId || null,
        aiConfidence:     m.aiConfidence || 100,
        qualityScore:     m.qualityScore || 100,
        createdAt:        m.createdAt || null,
      }));

      await CollectionBin.create({
        originalBundleId:  bundleId,
        immutableCollId:   null,
        name:              `[Recovered] Orphaned Modules (bundleId: ${bundleId.slice(-6)})`,
        icon:              "🗂️",
        instituteName:     orphanModules[0]?.instituteName || "unknown",
        moduleSnapshots,
        moduleIds:         orphanModules.map(m => m.moduleId),
        sourceDocumentIds: [...new Set(orphanModules.map(m => m.sourceDocumentId).filter(Boolean))],
        deletedAt:         new Date(),
        deletedBy:         "migration_script",
        deleteReason:      "Orphan cleanup migration — bundle was previously deleted without removing modules",
        status:            "SOFT_DELETED",
      });

      // Hard-delete the live orphan modules
      await Module.deleteMany({ bundleId });
      console.log(`[BIN] Moved ${moduleSnapshots.length} orphan modules to Recycle Bin for bundleId=${bundleId}`);
      binCreated += moduleSnapshots.length;
    }
  }

  console.log("\n========================================");
  console.log("  Migration Complete");
  console.log("========================================");
  if (PURGE) {
    console.log(`  Hard-deleted: ${hardDeleted} orphan modules`);
  } else {
    console.log(`  Moved to Recycle Bin: ${binCreated} orphan modules`);
    console.log(`  Review them in Data Manager → Recycle Bin and restore or purge as needed.`);
  }

  await mongoose.disconnect();
  console.log("[OK] Disconnected from MongoDB");
}

run().catch(err => {
  console.error("[ERROR]", err);
  process.exit(1);
});
