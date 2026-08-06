require("dotenv").config({ path: __dirname + "/../.env" });
const mongoose = require("mongoose");
const Bundle = require("../models/Bundle");
const { Module } = require("../models/Module");
const ActivityRecord = require("../models/ActivityRecord");

async function checkDB() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("Connected to DB.");

  const bundles = await Bundle.find({});
  console.log(`Bundles: ${bundles.length}`);
  for (const b of bundles) {
    const mods = await Module.find({ bundleId: b._id.toString() });
    console.log(`Bundle '${b.name}' has ${mods.length} modules.`);
  }

  const records = await ActivityRecord.find({});
  console.log(`Records: ${records.length}`);
  let missingModuleId = 0;
  let hasModuleId = 0;
  for (const r of records) {
    if (!r.moduleId) missingModuleId++;
    else hasModuleId++;
  }
  console.log(`Records without moduleId: ${missingModuleId}`);
  console.log(`Records with moduleId: ${hasModuleId}`);

  mongoose.disconnect();
}
checkDB().catch(console.error);
