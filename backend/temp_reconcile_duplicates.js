const mongoose = require('mongoose');
const { Module } = require('./models/Module');
const Bundle = require('./models/Bundle');
const ActivityRecord = require('./models/ActivityRecord');
require('dotenv').config();

async function run() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/edunexus');
  console.log('Connected to MongoDB');

  // 1. Reconcile Bundles (name + createdByUserId)
  console.log('--- Reconciling Bundles ---');
  const bundles = await Bundle.find({});
  const bundleMap = {};
  for(let b of bundles) {
    const key = `${b.name}|${b.createdByUserId}`;
    if(!bundleMap[key]) bundleMap[key] = [];
    bundleMap[key].push(b);
  }

  let bundleRemap = {}; // oldId -> newId
  let delBundles = 0;
  for(const key in bundleMap) {
    if(bundleMap[key].length > 1) {
      // Sort by creation date ascending (keep oldest as canonical)
      const sorted = bundleMap[key].sort((a, b) => a.createdAt - b.createdAt);
      const canonical = sorted[0];
      const duplicates = sorted.slice(1);
      
      console.log(`Bundle Group: ${key}, Canonical: ${canonical._id}, Duplicates: ${duplicates.length}`);
      
      for(let dup of duplicates) {
        bundleRemap[dup._id.toString()] = canonical._id.toString();
        await Bundle.findByIdAndDelete(dup._id);
        delBundles++;
      }
    }
  }
  console.log(`Bundles cleaned up: ${delBundles}`);

  // 2. Reconcile Modules (bundleId + name)
  console.log('--- Reconciling Modules ---');
  // First update bundleIds in modules to canonical
  if(Object.keys(bundleRemap).length > 0) {
    for(const oldId in bundleRemap) {
      await Module.updateMany({ bundleId: oldId }, { $set: { bundleId: bundleRemap[oldId] } });
    }
  }

  const modules = await Module.find({});
  const modMap = {};
  for(let m of modules) {
    const key = `${m.bundleId}|${m.name}`;
    if(!modMap[key]) modMap[key] = [];
    modMap[key].push(m);
  }

  let moduleRemap = {}; // old moduleId -> new moduleId
  let delModules = 0;
  for(const key in modMap) {
    if(modMap[key].length > 1) {
      const sorted = modMap[key].sort((a, b) => a.createdAt - b.createdAt);
      const canonical = sorted[0];
      const duplicates = sorted.slice(1);
      
      console.log(`Module Group: ${key}, Canonical: ${canonical.moduleId}, Duplicates: ${duplicates.length}`);
      
      for(let dup of duplicates) {
        moduleRemap[dup.moduleId] = canonical.moduleId;
        await Module.findByIdAndDelete(dup._id);
        delModules++;
      }
    }
  }
  console.log(`Modules cleaned up: ${delModules}`);

  // 3. Reconcile ActivityRecords (moduleId + userUUID + hash of formFields)
  console.log('--- Reconciling ActivityRecords ---');
  if(Object.keys(moduleRemap).length > 0) {
    for(const oldId in moduleRemap) {
      await ActivityRecord.updateMany({ moduleId: oldId }, { $set: { moduleId: moduleRemap[oldId] } });
    }
  }

  const records = await ActivityRecord.find({});
  const recordMap = {};
  for(let r of records) {
    // Generate a deterministic hash/string for formFields
    const formKeys = Object.keys(r.formFields || {}).sort();
    const formVals = formKeys.map(k => r.formFields[k]).join('|');
    const key = `${r.moduleId}|${r.userUUID}|${formVals}`;
    if(!recordMap[key]) recordMap[key] = [];
    recordMap[key].push(r);
  }

  let delRecords = 0;
  for(const key in recordMap) {
    if(recordMap[key].length > 1) {
      // Sort by creation date descending (keep latest as canonical)
      const sorted = recordMap[key].sort((a, b) => b.createdAt - a.createdAt);
      const canonical = sorted[0];
      const duplicates = sorted.slice(1);
      
      for(let dup of duplicates) {
        await ActivityRecord.findByIdAndDelete(dup._id);
        delRecords++;
      }
    }
  }
  console.log(`ActivityRecords cleaned up: ${delRecords}`);
  console.log('Reconciliation Complete.');
  process.exit(0);
}

run().catch(console.error);
