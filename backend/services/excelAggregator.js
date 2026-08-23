const ExcelJS = require('exceljs');
const { Module } = require('../models/Module');
const ActivityRecord = require('../models/ActivityRecord');

/**
 * Aggregates all data from all modules in a bundle and injects it into the provided Excel template.
 * @param {string} bundleId 
 * @param {string} instituteName 
 * @param {Buffer} templateBuffer 
 * @returns {Promise<Buffer>} Modified workbook buffer
 */
async function aggregateAndInject(bundleId, instituteName, templateBuffer) {
  // 1. Fetch all modules for this bundle
  const modules = await Module.find({ bundleId }).lean();
  const moduleIds = modules.map(m => m.moduleId);
  
  if (modules.length === 0) {
    throw new Error("No modules found for this collection.");
  }

  // 2. Fetch all records for these modules for the given institute
  const records = await ActivityRecord.find({
    moduleId: { $in: moduleIds },
    instituteId: instituteName,
    inRecycleBin: { $ne: true }
  }).lean();

  if (records.length === 0) {
    throw new Error("No submitted records found for this collection.");
  }

  // 3. Load user template
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(templateBuffer);
  
  // 4. Scan and inject data per sheet
  for (const sheet of workbook.worksheets) {
    const originalRows = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      // row.values can contain rich text objects if formatted, we need raw text for matching
      let rowValues = [];
      if (Array.isArray(row.values)) {
        rowValues = row.values.map(v => {
          if (v && typeof v === 'object' && v.richText) {
            return v.richText.map(rt => rt.text).join('');
          }
          return v;
        });
      } else if (row.values) {
          // If sparse object
          const maxCol = Math.max(...Object.keys(row.values).map(Number).filter(n => !isNaN(n)));
          for(let i=0; i<=maxCol; i++) {
              let v = row.values[i];
              if (v && typeof v === 'object' && v.richText) {
                  rowValues[i] = v.richText.map(rt => rt.text).join('');
              } else {
                  rowValues[i] = v;
              }
          }
      }
      originalRows.push({ rowNumber, values: rowValues, originalRow: row });
    });
    
    const headerMappings = [];
    
    // Detect header rows for each module
    for (const mod of modules) {
      if (!mod.fields || mod.fields.length === 0) continue;
      
      const modLabels = mod.fields.map(f => (f.label || f.name || "").toLowerCase().trim());
      let bestMatch = { rowIndex: -1, score: 0 };
      
      for (let i = 0; i < originalRows.length; i++) {
        const rowVals = originalRows[i].values;
        if (!rowVals) continue;
        
        let matchCount = 0;
        for (let j = 1; j < rowVals.length; j++) {
          if (!rowVals[j]) continue;
          const cellStr = String(rowVals[j]).toLowerCase().trim();
          if (modLabels.includes(cellStr) || modLabels.some(l => cellStr.includes(l))) {
            matchCount++;
          }
        }
        
        // Threshold: at least 2 fields matched, or all fields if the module has <2 fields
        const required = Math.min(2, modLabels.length);
        if (matchCount >= required && matchCount > bestMatch.score) {
          bestMatch = { rowIndex: i + 1, score: matchCount, matchedRow: rowVals };
        }
      }
      
      if (bestMatch.rowIndex > 0) {
        headerMappings.push({
          module: mod,
          headerRowNumber: bestMatch.rowIndex,
          matchedRow: bestMatch.matchedRow
        });
      }
    }
    
    // Sort descending by row number to allow safe row insertion without affecting upper row indices
    headerMappings.sort((a, b) => b.headerRowNumber - a.headerRowNumber);
    
    for (const mapping of headerMappings) {
      const { module: mod, headerRowNumber, matchedRow } = mapping;
      const modRecords = records.filter(r => r.moduleId === mod.moduleId);
      
      if (modRecords.length === 0) continue;
      
      const colMap = {};
      for (let j = 1; j < matchedRow.length; j++) {
        if (!matchedRow[j]) continue;
        const cellStr = String(matchedRow[j]).toLowerCase().trim();
        const matchedField = mod.fields.find(f => 
          (f.label && cellStr.includes(f.label.toLowerCase().trim())) || 
          (f.name && cellStr.includes(f.name.toLowerCase().trim()))
        );
        if (matchedField) {
          colMap[j] = matchedField.name;
        }
      }
      
      // Inject records
      for (let i = 0; i < modRecords.length; i++) {
        // Reverse order so they end up in normal order (since we insert at the same index)
        const record = modRecords[modRecords.length - 1 - i]; 
        const formFields = record.formFields || {};
        
        // Insert empty row
        const newRow = sheet.insertRow(headerRowNumber + 1, []);
        const headerRowObj = sheet.getRow(headerRowNumber);
        
        for (const colIdx of Object.keys(colMap)) {
          const fieldName = colMap[colIdx];
          const val = formFields[fieldName];
          const cell = newRow.getCell(Number(colIdx));
          cell.value = val !== undefined && val !== null ? String(val) : "";
          
          // Clone style from header but remove bold formatting to differentiate data from header
          const headerCell = headerRowObj.getCell(Number(colIdx));
          if (headerCell.style) {
             cell.style = JSON.parse(JSON.stringify(headerCell.style));
             if (cell.style.font) {
                 cell.style.font.bold = false;
             }
          }
        }
        newRow.commit();
      }
    }
  }

  // 5. Generate and return final buffer
  const outBuffer = await workbook.xlsx.writeBuffer();
  return outBuffer;
}

module.exports = {
  aggregateAndInject
};
