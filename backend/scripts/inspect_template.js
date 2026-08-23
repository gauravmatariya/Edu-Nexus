require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');

mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const ModuleTemplate = require(path.join(__dirname, '../models/ModuleTemplate'));
  const { Module } = require(path.join(__dirname, '../models/Module'));
  const ActivityRecord = require(path.join(__dirname, '../models/ActivityRecord'));

  const tpl = await ModuleTemplate.findOne({ moduleId: 'research_grant_3' }).lean();
  // THE CORRECT buffer extraction for Mongoose Binary type:
  const buf = Buffer.from(tpl.originalFileData.buffer);
  console.log('✅ buf len:', buf.length, '| ZIP:', buf[0] === 0x50 && buf[1] === 0x4b);

  // ── Test 1: xlsx-populate ──────────────────────────────────────────────────
  console.log('\n--- Testing xlsx-populate ---');
  try {
    const XlsxPopulate = require('xlsx-populate');
    const wb = await XlsxPopulate.fromDataAsync(buf);
    const sheets = wb.sheets().map(s => s.name());
    console.log('✅ xlsx-populate loaded. Sheets:', JSON.stringify(sheets));
    for (const sheet of wb.sheets()) {
      const ur = sheet.usedRange();
      if (!ur) { console.log(`  ${sheet.name()}: empty`); continue; }
      const lastCol = Math.min(ur.endCell().columnNumber(), 18);
      for (let r = 1; r <= Math.min(ur.endCell().rowNumber(), 3); r++) {
        const cells = [];
        for (let c = 1; c <= lastCol; c++) {
          const v = sheet.cell(r, c).value();
          const txt = v ? (typeof v === 'object' && v.richText ? v.richText.map(rt=>rt.text).join('') : String(v)) : '';
          if (txt.trim()) cells.push(`[c${c}]"${txt.substring(0,20)}"`);
        }
        if (cells.length) console.log(`  Row ${r}:`, cells.join(' | '));
      }
    }
  } catch(e) {
    console.log('❌ xlsx-populate FAILED:', e.message);
  }

  // ── Test 2: ExcelJS ────────────────────────────────────────────────────────
  console.log('\n--- Testing ExcelJS ---');
  try {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const sheets = wb.worksheets.map(s => s.name);
    console.log('✅ ExcelJS loaded. Sheets:', JSON.stringify(sheets));
    for (const sheet of wb.worksheets) {
      for (let r = 1; r <= Math.min(sheet.rowCount, 3); r++) {
        const row = sheet.getRow(r);
        const cells = [];
        row.eachCell({ includeEmpty: false }, (cell, c) => {
          const v = cell.value;
          const txt = (v && typeof v === 'object' && v.richText) ? v.richText.map(rt=>rt.text).join('') : (v ? String(v) : '');
          if (txt.trim()) cells.push(`[c${c}]"${txt.substring(0,20)}"`);
        });
        if (cells.length) console.log(`  [${sheet.name}] Row ${r}:`, cells.join(' | '));
      }
    }
  } catch(e) {
    console.log('❌ ExcelJS FAILED:', e.message);
    console.log('  Stack:', e.stack?.split('\n').slice(1,4).join('\n'));
  }

  // ── Full inject test ───────────────────────────────────────────────────────
  const mod = await Module.findOne({ moduleId: 'research_grant_3' }).lean();
  const records = await ActivityRecord.find({ moduleId: 'research_grant_3', inRecycleBin: { $ne: true } }).lean();
  console.log('\nmod.sheetSection:', JSON.stringify(mod.sheetSection));
  console.log('Records:', records.length);

  // sourceRef maps: colIndex is 0-based, rowIndex is 0-based
  // sourceRef.rowIndex=1 → 1-indexed row 2 is the HEADER ROW
  // Data starts at row 3
  const headerRowNum = (mod.fields[0]?.sourceRef?.rowIndex ?? 1) + 1;
  console.log('Header row (1-indexed):', headerRowNum);
  console.log('Data starts at row:', headerRowNum + 1);

  // colMap: fieldName → 1-indexed column
  const colMap = {};
  for (const f of mod.fields) {
    if (f.sourceRef?.colIndex !== undefined) {
      colMap[f.name] = f.sourceRef.colIndex + 1;
    }
  }
  console.log('\ncolMap preview (first 5):', JSON.stringify(Object.entries(colMap).slice(0,5)));
  console.log('Unmapped fields:', mod.fields.filter(f=>!colMap[f.name]).map(f=>f.name));

  await mongoose.disconnect();
}).catch(e => { console.error('ERROR:', e.message); process.exit(1); });
