require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const path = require('path');
const fs   = require('fs');
const mongoose = require('mongoose');

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const ModuleTemplate = require(path.join(__dirname, '../models/ModuleTemplate'));
  const { Module }     = require(path.join(__dirname, '../models/Module'));
  const ActivityRecord = require(path.join(__dirname, '../models/ActivityRecord'));
  const { injectIntoTemplate } = require(path.join(__dirname, '../services/strictTemplateExport'));

  const mod     = await Module.findOne({ moduleId: 'research_grant_3' }).lean();
  const tpl     = await ModuleTemplate.findOne({ moduleId: 'research_grant_3' }).lean();
  const records = await ActivityRecord.find({ moduleId: 'research_grant_3', inRecycleBin: { $ne: true } }).lean();

  console.log(`Module: ${mod.name} | Template: ${tpl.originalFileName} | Records: ${records.length}`);

  const outputBuf = await injectIntoTemplate(tpl.originalFileData, mod, records);

  const outPath = path.join(__dirname, '../test_output_final.xlsx');
  fs.writeFileSync(outPath, outputBuf);
  console.log('\n✅ SUCCESS! Written to backend/test_output_final.xlsx');
  console.log('Open this file in Excel/LibreOffice and verify:');
  console.log('  1. Data is populated in correct columns');
  console.log('  2. All styling (colors, fonts, borders, merges) is preserved');

  await mongoose.disconnect();
}).catch(e => { console.error('FATAL:', e.message, '\n', e.stack?.split('\n').slice(0,5).join('\n')); process.exit(1); });
