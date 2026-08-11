/**
 * migrate_orphan_modules.js
 *
 * One-time migration script to clean up existing "orphaned" modules.
 * A module is considered an orphan if its `bundleId` is empty, null,
 * or points to a Bundle document that no longer exists in the active state.
 *
 * These modules appear in "Other Modules" in the Data Manager but are
 * hidden in Add New Module. This script moves them to the Recycle Bin.
 *
 * USAGE:
 *   node migrate_orphan_modules.js [--dry-run]
 */

require("dotenv").config();

const mongoose     = require("mongoose");
const { Module }   = require("./models/Module");
const Bundle       = require("./models/Bundle");
const CollectionBin = require("./models/CollectionBin");
const ActivityRecord = require("./models/ActivityRecord");
const ModuleTemplate = require("./models/ModuleTemplate");
const AssignedModule = require("./models/AssignedModule");

const args    = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");

async function run() {
  console.log("========================================");
  console.log("  EduNexus — Orphan Module Migration");
  console.log("========================================");
  console.log(`Mode: ${DRY_RUN ? "DRY RUN (no changes)" : "MOVE TO BIN"}`);
  console.log("");

  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI);
  console.log("[OK] Connected to MongoDB");

  // Get all active bundles
  const activeBundles = await Bundle.find({ inRecycleBin: { $ne: true } }).lean();
  const activeBundleIds = new Set(activeBundles.map(b => b._id.toString()));

  // Find all active modules (not in recycle bin)
  const activeModules = await Module.find({ inRecycleBin: { $ne: true } }).lean();
  
  const orphanModules = activeModules.filter(m => {
    // If bundleId is missing, empty, or not in the set of active bundle IDs, it's an orphan
    return !m.bundleId || !activeBundleIds.has(m.bundleId.toString());
  });

  console.log(`[INFO] Found ${orphanModules.length} orphaned modules.`);

  if (orphanModules.length === 0) {
    console.log("\n[CLEAN] No orphaned modules found. Data Manager is already clean.");
    await mongoose.disconnect();
    return;
  }

  let binCreated = 0;

  for (const mod of orphanModules) {
    console.log(`  └─ Orphan: ${mod.name} (moduleId: ${mod.moduleId}, bundleId: ${mod.bundleId || 'NONE'})`);
    
    if (!DRY_RUN) {
      // 1. Create a CollectionBin entry for this single module
      const [binEntry] = await CollectionBin.create([{
        originalBundleId:  mod.bundleId || `ORPHAN_${mod.moduleId}`,
        immutableCollId:   mod.immutableCollId || null,
        name:              `[Recovered Orphan] ${mod.name}`,
        icon:              mod.icon || "📋",
        subtitle:          "Orphaned Module Cleanup",
        instituteName:     mod.instituteName || "unknown",
        moduleCount:       1,
        recordCount:       await ActivityRecord.countDocuments({ moduleId: mod.moduleId }),
        templateCount:     await ModuleTemplate.countDocuments({ moduleId: mod.moduleId }),
        assignmentCount:   await AssignedModule.countDocuments({ moduleId: mod.moduleId }),
        moduleIds:         [mod.moduleId],
        sourceDocumentIds: mod.sourceDocumentId ? [mod.sourceDocumentId] : [],
        deletedAt:         new Date(),
        deletedBy:         "migration_script",
        deleteReason:      "Orphan cleanup migration",
        status:            "SOFT_DELETED",
      }]);

      const binId = binEntry.binId;
      const softDeleteUpdate = { inRecycleBin: true, binId: binId };

      // 2. Soft delete the module and dependents
      await Module.updateOne({ _id: mod._id }, { $set: softDeleteUpdate });
      await ActivityRecord.updateMany({ moduleId: mod.moduleId }, { $set: softDeleteUpdate });
      await ModuleTemplate.updateMany({ moduleId: mod.moduleId }, { $set: softDeleteUpdate });
      await AssignedModule.updateMany({ moduleId: mod.moduleId }, { $set: softDeleteUpdate });
      
      binCreated++;
    }
  }

  console.log("\n========================================");
  console.log("  Migration Complete");
  console.log("========================================");
  if (DRY_RUN) {
    console.log(`  [DRY RUN] Would have moved ${orphanModules.length} orphan modules to Recycle Bin.`);
  } else {
    console.log(`  Moved to Recycle Bin: ${binCreated} orphan modules.`);
    console.log(`  Review them in Data Manager → Recycle Bin and restore as needed.`);
  }

  await mongoose.disconnect();
  console.log("[OK] Disconnected from MongoDB");
}

run().catch(err => {
  console.error("[ERROR]", err);
  process.exit(1);
});
