require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const path = require('path');
const mongoose = require('mongoose');

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const ActivityRecord = require(path.join(__dirname, '../models/ActivityRecord'));
  const { Module } = require(path.join(__dirname, '../models/Module'));
  const ModuleTemplate = require(path.join(__dirname, '../models/ModuleTemplate'));

  // Find a record that has actual data (most recent)
  const rec = await ActivityRecord.findOne({
    inRecycleBin: { $ne: true }
  }).sort({ updatedAt: -1 }).lean();

  if (!rec) { console.log('NO RECORDS FOUND'); process.exit(0); }

  console.log('=== ACTIVITY RECORD ===');
  console.log('moduleId:', rec.moduleId);
  console.log('status:', rec.status);
  const fkeys = Object.keys(rec.formFields || {});
  console.log('formFields KEYS:', JSON.stringify(fkeys));
  console.log('formFields SAMPLE:', JSON.stringify(rec.formFields, null, 2).substring(0, 1000));

  const mod = await Module.findOne({ moduleId: rec.moduleId }).lean();
  if (mod) {
    console.log('\n=== MODULE ===');
    console.log('name:', mod.name);
    console.log('hasTemplate:', mod.hasTemplate);
    console.log('sheetSection:', mod.sheetSection);
    console.log('fields (name → label → sourceRef):');
    (mod.fields || []).forEach(f => {
      const sr = f.sourceRef ? JSON.stringify(f.sourceRef) : 'none';
      console.log('  name:', JSON.stringify(f.name), '| label:', JSON.stringify(f.label), '| sourceRef:', sr);
    });

    const tpl = await ModuleTemplate.findOne({ moduleId: rec.moduleId }, { originalFileData: 0 }).lean();
    if (tpl) {
      console.log('\n=== MODULETEMPLATE ===');
      console.log('originalFileName:', tpl.originalFileName);
      console.log('originalMimeType:', tpl.originalMimeType);
      console.log('mappingRules:', JSON.stringify(tpl.mappingRules || [], null, 2).substring(0, 800));
    } else {
      console.log('\nNO MODULETEMPLATE for this moduleId');
    }
  } else {
    console.log('MODULE NOT FOUND for moduleId:', rec.moduleId);
  }

  // Also check any module WITH hasTemplate=true and a record
  const modsWithTpl = await Module.find({ hasTemplate: true }).lean();
  for (const m of modsWithTpl) {
    if (m.moduleId === rec.moduleId) continue;
    const r2 = await ActivityRecord.findOne({ moduleId: m.moduleId, inRecycleBin: { $ne: true } }).lean();
    if (r2) {
      console.log('\n=== hasTemplate MODULE (with records) ===');
      console.log('moduleId:', m.moduleId, '| name:', m.name);
      console.log('module fields:', (m.fields||[]).map(f=>`${f.name}→"${f.label}"`).join(', '));
      console.log('record formFields:', JSON.stringify(r2.formFields, null, 2).substring(0, 600));
      break;
    }
  }

  await mongoose.disconnect();
}).catch(e => { console.error('DB ERROR:', e.message); process.exit(1); });
