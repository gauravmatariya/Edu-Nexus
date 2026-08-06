require("dotenv").config({ path: __dirname + "/../.env" });
const mongoose = require("mongoose");
const Bundle = require("../models/Bundle");
const { Module } = require("../models/Module");
const SourceDocument = require("../models/SourceDocument");

async function runMigration() {
  console.log("Connecting to MongoDB...");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("Connected.\n");

  const isDryRun = process.argv.includes("--dry-run");
  if (isDryRun) {
    console.log("=== DRY RUN MODE: No changes will be saved ===\n");
  }

  const bundles = await Bundle.find({});
  console.log(`Found ${bundles.length} total collections (Bundles). Analyzing...\n`);

  let corruptedCount = 0;
  let fixedCount = 0;
  let reviewCount = 0;

  for (const bundle of bundles) {
    const modules = await Module.find({ bundleId: bundle._id.toString() });
    
    // Group modules by sourceDocumentId
    const docGroups = {};
    let manualModulesCount = 0;

    for (const mod of modules) {
      const docId = mod.sourceDocumentId;
      if (!docId) {
        manualModulesCount++;
      } else {
        if (!docGroups[docId]) {
          docGroups[docId] = [];
        }
        docGroups[docId].push(mod);
      }
    }

    const distinctDocIds = Object.keys(docGroups);
    
    // A bundle is corrupted if it has modules from more than one AI generation
    if (distinctDocIds.length > 1) {
      corruptedCount++;
      console.log(`[CORRUPTED] Bundle ID: ${bundle._id} | Name: "${bundle.name}"`);
      console.log(`  - Contains modules from ${distinctDocIds.length} distinct AI generations.`);
      console.log(`  - Contains ${manualModulesCount} manual modules.`);

      if (manualModulesCount > 0) {
        // Mixed manual and AI forms - mark for review
        reviewCount++;
        const newName = `[Requires Review] ${bundle.name}`;
        console.log(`  -> Action: Mixed content. Renaming bundle to "${newName}"`);
        
        if (!isDryRun) {
          bundle.name = newName;
          await bundle.save();
        }
      } else {
        // Purely AI generated but merged - we can separate them safely
        console.log(`  -> Action: Separating into ${distinctDocIds.length} independent bundles.`);
        fixedCount++;

        if (!isDryRun) {
          for (const docId of distinctDocIds) {
            const doc = await SourceDocument.findOne({ documentId: docId });
            const docName = doc ? (doc.originalName || bundle.name) : bundle.name;
            const newBundleName = docName.replace(/\.[^/.]+$/, ""); // strip extension
            
            // Create a new bundle for this document ID
            const newBundle = await Bundle.create({
              name: newBundleName,
              icon: bundle.icon || "AI",
              subtitle: `Recovered AI Generation - ${docGroups[docId].length} module(s)`,
              accentGrad: bundle.accentGrad,
              accentColor: bundle.accentColor,
              createdByUserId: bundle.createdByUserId,
              instituteName: bundle.instituteName,
              immutableCollId: Bundle.generateImmutableCollId()
            });

            // Move the modules to the new bundle
            for (const mod of docGroups[docId]) {
              mod.bundleId = newBundle._id.toString();
              mod.immutableCollId = newBundle.immutableCollId;
              await mod.save();
            }

            // Update the SourceDocument
            if (doc) {
              doc.linkedBundleId = newBundle._id.toString();
              await doc.save();
            }
            
            console.log(`    - Created new bundle "${newBundle.name}" with ${docGroups[docId].length} modules.`);
          }

          // Delete the original empty bundle
          await Bundle.findByIdAndDelete(bundle._id);
          console.log(`    - Deleted original corrupted bundle.`);
        }
      }
      console.log("--------------------------------------------------");
    }
  }

  console.log("\n=== Phase 2: Fixing Orphaned Records ===");
  const ActivityRecord = require("../models/ActivityRecord");
  const records = await ActivityRecord.find({ $or: [{ moduleId: null }, { moduleId: "" }] });
  console.log(`Found ${records.length} records missing moduleId.`);
  
  let recordsFixed = 0;
  for (const record of records) {
    if (!record.moduleName) continue;
    
    // Find the most recent module with the same name.
    const matchingModule = await Module.findOne({ name: record.moduleName, lifecycleStatus: { $ne: "Archived" } }).sort({ createdAt: -1 });
    if (matchingModule && matchingModule.moduleId) {
      if (!isDryRun) {
        await ActivityRecord.updateOne({ _id: record._id }, { $set: { moduleId: matchingModule.moduleId } });
      }
      recordsFixed++;
    }
  }
  
  if (isDryRun) {
    console.log(`Would fix ${recordsFixed} orphaned records.`);
  } else {
    console.log(`Successfully fixed ${recordsFixed} orphaned records.`);
  }

  console.log("\n=== Migration Summary ===");
  console.log(`Total Collections Analyzed:  ${bundles.length}`);
  console.log(`Corrupted Collections Found: ${corruptedCount}`);
  if (isDryRun) {
    console.log(`Would Fix (Separate):        ${fixedCount}`);
    console.log(`Would Mark For Review:       ${reviewCount}`);
    console.log(`Would Fix Orphaned Records:  ${recordsFixed}`);
  } else {
    console.log(`Successfully Fixed:          ${fixedCount}`);
    console.log(`Marked For Review:           ${reviewCount}`);
    console.log(`Orphaned Records Fixed:      ${recordsFixed}`);
  }

  mongoose.disconnect();
  console.log("Disconnected.");
}

runMigration().catch(console.error);
