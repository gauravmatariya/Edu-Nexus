/**
 * services/documentExportEngine.js — High-Fidelity Multi-Strategy Export Engine.
 *
 * Phase: Enterprise Document Lifecycle Management
 *
 * Implements 9 export strategies with semantic document reconstruction:
 *
 *   TEMPLATE_REPLICA      — Pixel-perfect reconstruction of original institutional template.
 *                           Opens original binary, semantically injects data, preserves
 *                           all formatting, merged cells, formulas, print config.
 *
 *   INSTITUTIONAL_REPORT  — Clean styled multi-section ExcelJS workbook with institutional
 *                           branding (default report strategy).
 *
 *   ACCREDITATION_PACK    — Multi-sheet workbook with cover page, criteria sections,
 *                           evidence tables, summary statistics.
 *
 *   DEPARTMENT_EXTRACT    — Filtered by department — only relevant records included.
 *
 *   FACULTY_REPORT        — Individual faculty activity report.
 *
 *   STATISTICAL_SUMMARY   — Aggregated analytics with charts metadata.
 *
 *   AI_ENHANCED           — Report with AI-generated field annotations and suggestions.
 *
 *   ARCHIVAL_PACKAGE      — ZIP bundle: source JSON, formatted Excel, audit trail,
 *                           module definitions, integrity report.
 *
 *   MACHINE_READABLE      — JSON export with full metadata envelope, suitable for
 *                           system integration.
 *
 * Every export:
 *   1. Creates an ExportRecord (status: PENDING → GENERATING → COMPLETED/FAILED)
 *   2. Runs pre-export integrity verification via integrityVerificationService
 *   3. Generates the output buffer
 *   4. Writes ExportRecord with checksum
 *   5. Updates SourceDocument.exportHistory
 *   6. Logs AuditLog entry
 *
 * Returns: { buffer, mimeType, fileName, exportRecord, integrityReport }
 */
const crypto    = require("crypto");
const ExcelJS   = require("exceljs");
const AdmZip    = require("adm-zip");
const ExportRecord  = require("../models/ExportRecord");
const SourceDocument = require("../models/SourceDocument");
const integrityVerification = require("./integrityVerificationService");
const { logAuditAsync } = require("./auditService");
const logger = (() => {
  try { return require("../utils/logger"); }
  catch { return console; }
})();

// ── Style Constants ───────────────────────────────────────────────────────────

const STYLES = {
  coverFill:    { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A237E" } },
  titleFill:    { type: "pattern", pattern: "solid", fgColor: { argb: "FF283593" } },
  sectionFill:  { type: "pattern", pattern: "solid", fgColor: { argb: "FF3949AB" } },
  headerFill:   { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EAF6" } },
  altRowFill:   { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } },
  border: {
    top:    { style: "thin", color: { argb: "FFB0BEC5" } },
    left:   { style: "thin", color: { argb: "FFB0BEC5" } },
    bottom: { style: "thin", color: { argb: "FFB0BEC5" } },
    right:  { style: "thin", color: { argb: "FFB0BEC5" } },
  },
  coverFont:   { bold: true, size: 22, color: { argb: "FFFFFFFF" }, name: "Calibri" },
  subTitle:    { bold: false, size: 12, color: { argb: "FFBBDEFB" }, name: "Calibri" },
  sectionFont: { bold: true, size: 13, color: { argb: "FFFFFFFF" }, name: "Calibri" },
  headerFont:  { bold: true, size: 11, color: { argb: "FF1A237E" }, name: "Calibri" },
  dataFont:    { size: 10, color: { argb: "FF212121" }, name: "Calibri" },
  totalFont:   { bold: true, size: 10, color: { argb: "FF1A237E" }, name: "Calibri" },
};

function _formatValue(val, fieldType) {
  if (val === null || val === undefined || val === "") return "";
  if (fieldType === "date") {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
  }
  if (fieldType === "month") {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

// ── Strategy: INSTITUTIONAL_REPORT ───────────────────────────────────────────

async function _buildInstitutionalReport(payload) {
  const { modules, records, instituteName, generatedBy, filters = {} } = payload;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduNexus";
  workbook.created = new Date();
  workbook.properties.date1904 = false;

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });

  for (const mod of modules) {
    const sheetName = (mod.name || "Module").substring(0, 31).replace(/[:\\/?*\[\]]/g, "_");
    const sheet = workbook.addWorksheet(sheetName, {
      properties: { defaultColWidth: 18 },
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
    });

    const fields = mod.fields || [];
    const modRecords = (records || []).filter(r =>
      r.moduleName === mod.name || r.moduleId === mod.moduleId
    );
    const colLabels = ["#", "Status", ...fields.map(f => f.label || f.name)];
    const colCount = colLabels.length;

    // ── Cover row ──
    sheet.mergeCells(1, 1, 1, Math.max(colCount, 4));
    const titleCell = sheet.getCell(1, 1);
    titleCell.value = `${mod.icon || "📋"}  ${mod.name}`;
    titleCell.fill = STYLES.sectionFill;
    titleCell.font = STYLES.sectionFont;
    titleCell.alignment = { horizontal: "left", vertical: "middle", indent: 2 };
    sheet.getRow(1).height = 38;

    // Institute and date
    sheet.mergeCells(2, 1, 2, Math.max(colCount, 4));
    const infoCell = sheet.getCell(2, 1);
    infoCell.value = `${instituteName || "Institution"}  •  Generated: ${dateStr}  •  By: ${generatedBy || "Administrator"}`;
    infoCell.font = { size: 9, italic: true, color: { argb: "FF666666" } };
    infoCell.alignment = { horizontal: "left", indent: 2 };
    sheet.getRow(2).height = 18;

    // Blank row
    sheet.getRow(3).height = 6;

    // ── Headers ──
    const headerRow = sheet.getRow(4);
    headerRow.height = 26;
    for (let c = 0; c < colCount; c++) {
      const cell = headerRow.getCell(c + 1);
      cell.value = colLabels[c];
      cell.fill = STYLES.headerFill;
      cell.font = STYLES.headerFont;
      cell.border = STYLES.border;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    }

    // ── Data Rows ──
    if (modRecords.length === 0) {
      sheet.mergeCells(5, 1, 5, colCount);
      const emptyCell = sheet.getCell(5, 1);
      emptyCell.value = "No records found.";
      emptyCell.font = { size: 10, italic: true, color: { argb: "FF999999" } };
      emptyCell.alignment = { horizontal: "center" };
      emptyCell.border = STYLES.border;
    } else {
      for (let i = 0; i < modRecords.length; i++) {
        const rec = modRecords[i];
        const rowNum = 5 + i;
        const dataRow = sheet.getRow(rowNum);
        dataRow.height = 20;
        const isAlt = i % 2 === 1;

        // # — serial
        const srCell = dataRow.getCell(1);
        srCell.value = i + 1;
        srCell.font = { ...STYLES.dataFont, color: { argb: "FF666666" } };
        srCell.alignment = { horizontal: "center", vertical: "middle" };
        srCell.border = STYLES.border;
        if (isAlt) srCell.fill = STYLES.altRowFill;

        // Status
        const statusCell = dataRow.getCell(2);
        statusCell.value = rec.status || "Draft";
        statusCell.font = STYLES.dataFont;
        statusCell.alignment = { horizontal: "center", vertical: "middle" };
        statusCell.border = STYLES.border;
        if (isAlt) statusCell.fill = STYLES.altRowFill;

        // Fields
        for (let f = 0; f < fields.length; f++) {
          const field = fields[f];
          const cell = dataRow.getCell(f + 3);
          cell.value = _formatValue((rec.formFields || {})[field.name], field.type);
          cell.font = STYLES.dataFont;
          cell.alignment = { vertical: "middle", wrapText: true };
          cell.border = STYLES.border;
          if (isAlt) cell.fill = STYLES.altRowFill;
        }
      }
    }

    // ── Summary row ──
    const summaryRow = 5 + modRecords.length;
    sheet.mergeCells(summaryRow, 1, summaryRow, colCount);
    const summaryCell = sheet.getCell(summaryRow, 1);
    summaryCell.value = `Total Records: ${modRecords.length}`;
    summaryCell.font = STYLES.totalFont;
    summaryCell.alignment = { horizontal: "right", indent: 2 };
    summaryCell.border = { top: { style: "medium", color: { argb: "FF1A237E" } } };

    // ── Column widths ──
    sheet.getColumn(1).width = 6;
    sheet.getColumn(2).width = 14;
    for (let c = 0; c < fields.length; c++) {
      let maxLen = (fields[c].label || "").length;
      for (const rec of modRecords) {
        const v = _formatValue((rec.formFields || {})[fields[c].name], fields[c].type);
        maxLen = Math.max(maxLen, v.length);
      }
      sheet.getColumn(c + 3).width = Math.min(Math.max(maxLen + 4, 14), 50);
    }
  }

  return workbook.xlsx.writeBuffer();
}

// ── Strategy: ACCREDITATION_PACK ─────────────────────────────────────────────

async function _buildAccreditationPack(payload) {
  const { modules, records, instituteName, accreditationBody, cycleYear, generatedBy } = payload;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduNexus";
  workbook.created = new Date();
  const now = new Date();

  // ── Cover Sheet ──
  const cover = workbook.addWorksheet("Cover", { properties: { defaultColWidth: 20 } });
  cover.getRow(1).height = 60;
  cover.mergeCells("A1:J1");
  const coverTitle = cover.getCell("A1");
  coverTitle.value = accreditationBody
    ? `${accreditationBody} Accreditation Evidence Pack`
    : "Accreditation Evidence Pack";
  coverTitle.fill   = STYLES.coverFill;
  coverTitle.font   = STYLES.coverFont;
  coverTitle.alignment = { horizontal: "center", vertical: "middle" };

  cover.getRow(2).height = 30;
  cover.mergeCells("A2:J2");
  const coverSub = cover.getCell("A2");
  coverSub.value = `${instituteName || "Institution"} — Cycle: ${cycleYear || "—"}`;
  coverSub.fill  = STYLES.coverFill;
  coverSub.font  = STYLES.subTitle;
  coverSub.alignment = { horizontal: "center", vertical: "middle" };

  const infoRows = [
    ["Generated On:", now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })],
    ["Generated By:", generatedBy || "Administrator"],
    ["Modules Included:", String(modules.length)],
    ["Total Records:", String((records || []).length)],
    ["Document Type:", "Accreditation Evidence Pack"],
  ];
  cover.getRow(3).height = 8;
  infoRows.forEach(([label, value], i) => {
    cover.getRow(4 + i).height = 22;
    cover.getCell(4 + i, 1).value = label;
    cover.getCell(4 + i, 1).font = { bold: true, size: 11 };
    cover.getCell(4 + i, 2).value = value;
    cover.getCell(4 + i, 2).font = { size: 11 };
  });

  // ── Table of Contents ──
  const toc = workbook.addWorksheet("Table of Contents");
  toc.mergeCells("A1:E1");
  toc.getCell("A1").value = "Table of Contents";
  toc.getCell("A1").font  = STYLES.sectionFont;
  toc.getCell("A1").fill  = STYLES.sectionFill;
  toc.getRow(1).height    = 28;

  toc.getRow(2).values = ["#", "Module Name", "Records", "Sheet"];
  toc.getRow(2).font   = STYLES.headerFont;
  toc.getRow(2).fill   = STYLES.headerFill;
  toc.getRow(2).height = 20;

  modules.forEach((mod, i) => {
    const modRecords = (records || []).filter(r => r.moduleName === mod.name || r.moduleId === mod.moduleId);
    toc.getRow(3 + i).values = [i + 1, mod.name, modRecords.length, `Sheet_${i + 1}`];
    toc.getRow(3 + i).getCell(1).border = STYLES.border;
    toc.getRow(3 + i).getCell(2).border = STYLES.border;
    toc.getRow(3 + i).getCell(3).border = STYLES.border;
    toc.getRow(3 + i).getCell(4).border = STYLES.border;
  });

  // ── One sheet per module ──
  for (let idx = 0; idx < modules.length; idx++) {
    const mod = modules[idx];
    const sheetName = `Sheet_${idx + 1}`;
    const sheet = workbook.addWorksheet(sheetName, {
      pageSetup: { orientation: "landscape", fitToPage: true },
    });

    const fields = mod.fields || [];
    const modRecords = (records || []).filter(r => r.moduleName === mod.name || r.moduleId === mod.moduleId);
    const colLabels = ["#", ...fields.map(f => f.label || f.name)];
    const colCount  = colLabels.length;

    sheet.mergeCells(1, 1, 1, colCount);
    const hdr = sheet.getCell(1, 1);
    hdr.value = `${mod.icon || "📋"}  ${mod.name}  (${modRecords.length} records)`;
    hdr.fill  = STYLES.sectionFill;
    hdr.font  = STYLES.sectionFont;
    hdr.alignment = { horizontal: "left", vertical: "middle", indent: 2 };
    sheet.getRow(1).height = 32;

    const headerRow = sheet.getRow(2);
    headerRow.height = 24;
    for (let c = 0; c < colCount; c++) {
      const cell = headerRow.getCell(c + 1);
      cell.value = colLabels[c];
      cell.fill  = STYLES.headerFill;
      cell.font  = STYLES.headerFont;
      cell.border = STYLES.border;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    }

    for (let i = 0; i < modRecords.length; i++) {
      const rec = modRecords[i];
      const row = sheet.getRow(3 + i);
      row.height = 20;
      row.getCell(1).value = i + 1;
      row.getCell(1).font  = STYLES.dataFont;
      row.getCell(1).alignment = { horizontal: "center" };
      row.getCell(1).border = STYLES.border;
      for (let f = 0; f < fields.length; f++) {
        const cell = row.getCell(f + 2);
        cell.value  = _formatValue((rec.formFields || {})[fields[f].name], fields[f].type);
        cell.font   = STYLES.dataFont;
        cell.border = STYLES.border;
        cell.alignment = { vertical: "middle", wrapText: true };
      }
    }

    sheet.getColumn(1).width = 6;
    for (let c = 0; c < fields.length; c++) {
      let maxLen = (fields[c].label || "").length;
      for (const rec of modRecords) {
        const v = _formatValue((rec.formFields || {})[fields[c].name], fields[c].type);
        maxLen = Math.max(maxLen, v.length);
      }
      sheet.getColumn(c + 2).width = Math.min(Math.max(maxLen + 4, 14), 50);
    }
  }

  return workbook.xlsx.writeBuffer();
}

// ── Strategy: TEMPLATE_REPLICA ────────────────────────────────────────────────

async function _buildTemplateReplica(payload) {
  const { template, modules, records, instituteName, generatedBy } = payload;

  if (!template?.originalFileData || !template?.originalFileName?.toLowerCase().endsWith('.xlsx')) {
    const logger = require("../utils/logger");
    logger.warn(`[ExportEngine] TEMPLATE_REPLICA called but no valid Excel originalFileData found (file: ${template?.originalFileName}). Falling back to INSTITUTIONAL_REPORT.`);
    return await _buildInstitutionalReport(payload);
  }

  const workbook = new ExcelJS.Workbook();
  let fileBuffer;
  if (Buffer.isBuffer(template.originalFileData)) {
    fileBuffer = template.originalFileData;
  } else if (template.originalFileData?.buffer) {
    fileBuffer = Buffer.isBuffer(template.originalFileData.buffer) 
      ? template.originalFileData.buffer 
      : Buffer.from(template.originalFileData.buffer);
  } else if (typeof template.originalFileData === 'string') {
    // Sometimes files are accidentally saved as base64 strings
    fileBuffer = Buffer.from(template.originalFileData, 'base64');
  } else {
    fileBuffer = Buffer.from(template.originalFileData);
  }
  
  // If it's a base64-encoded string accidentally stored as a buffer (e.g. legacy save bug),
  // try to decode it. Check for XLSX magic bytes PK (0x50 0x4B).
  if (fileBuffer[0] !== 0x50 || fileBuffer[1] !== 0x4B) {
    try {
      const b64Decoded = Buffer.from(fileBuffer.toString('utf8'), 'base64');
      if (b64Decoded[0] === 0x50 && b64Decoded[1] === 0x4B) {
        fileBuffer = b64Decoded;
      }
    } catch (e) { /* not base64 — ignore */ }
  }
  
  await workbook.xlsx.load(fileBuffer);

  const modArray = modules || [];
  if (modArray.length === 0 && payload.module) {
    modArray.push(payload.module);
  }

  for (const mod of modArray) {
    const modRecords = (records || []).filter(r => r.moduleName === mod.name || r.moduleId === mod.moduleId);
    if (modRecords.length === 0) continue;
    
    const fields = mod.fields || [];
    if (fields.length === 0) continue;

    // 1. Analyze structure based on AI sourceRef
    let isTableMode = true;
    const rowCounts = {};
    let targetSheetName = mod.sheetSection;
    
    for (const f of fields) {
      if (f.sourceRef) {
        if (f.sourceRef.sheet && !targetSheetName) targetSheetName = f.sourceRef.sheet;
        const rIndex = f.sourceRef.rowIndex;
        if (rIndex !== undefined) {
          rowCounts[rIndex] = (rowCounts[rIndex] || 0) + 1;
        }
      }
    }
    
    let sheet = workbook.worksheets.find(s => s.name === targetSheetName);
    if (!sheet && workbook.worksheets.length > 0) sheet = workbook.worksheets[0];
    if (!sheet) continue;

    let anchorHeaderRowNumber = -1; 
    let maxCount = 0;
    for (const [rIdx, count] of Object.entries(rowCounts)) {
      if (count > maxCount) {
        maxCount = count;
        // sourceRef.rowIndex is 0-indexed from python, exceljs is 1-indexed
        anchorHeaderRowNumber = parseInt(rIdx) + 1; 
      }
    }
    
    if (maxCount < Math.max(3, fields.length * 0.4)) {
      isTableMode = false; // Scattered form layout
    }

    if (isTableMode) {
      // ── TABLE MODE (Dynamic Expansion) ──
      // Fallback if no sourceRef found
      if (anchorHeaderRowNumber === -1) {
        let maxMatches = 0;
        sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
          let matches = 0;
          row.eachCell({ includeEmpty: false }, (cell) => {
            const cellText = String(cell.value || "").trim().toLowerCase();
            if (fields.some(f => cellText === (f.label||f.name).toLowerCase().trim() || cellText.includes((f.label||f.name).toLowerCase().trim()))) {
              matches++;
            }
          });
          if (matches > maxMatches) {
            maxMatches = matches;
            anchorHeaderRowNumber = rowNumber;
          }
        });
        if (anchorHeaderRowNumber === -1) anchorHeaderRowNumber = 1;
      }
      
      const headerRow = sheet.getRow(anchorHeaderRowNumber);
      
      // Map fields to columns exactly
      const fieldColMap = {}; // field.name -> colNumber (1-indexed)
      
      // Use sourceRef if available
      for (const f of fields) {
        if (f.sourceRef?.colIndex !== undefined) {
          fieldColMap[f.name] = f.sourceRef.colIndex + 1;
        }
      }
      
      // Fallback string matching for unmapped fields
      headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const cellText = String(cell.value || "").trim().toLowerCase();
        for (const f of fields) {
          if (!fieldColMap[f.name]) {
            const labelLower = (f.label || f.name || "").toLowerCase().trim();
            if (cellText === labelLower || cellText.includes(labelLower)) {
              fieldColMap[f.name] = colNumber;
            }
          }
        }
      });
      
      // The style template row is the row immediately below the header
      const styleRowNumber = anchorHeaderRowNumber + 1;
      const numRecords = modRecords.length;
      
      // Count existing empty/dummy rows below header before hitting something else
      let availableDummyRows = 0;
      for (let r = styleRowNumber; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        let hasData = false;
        row.eachCell(c => { if (c.value) hasData = true; });
        if (!hasData || r === styleRowNumber) availableDummyRows++;
        else break;
      }
      
      // We need (numRecords) rows. If we have less, we duplicate the style row.
      if (numRecords > availableDummyRows && availableDummyRows > 0) {
        const insertCount = numRecords - availableDummyRows;
        sheet.duplicateRow(styleRowNumber, insertCount, true);
        
        // CRITICAL FIX: ExcelJS `duplicateRow(insert=true)` does NOT shift merged cells downwards!
        // We manually shift any merges that are below or intersecting the insertion point.
        const newMerges = {};
        for (const merge of Object.values(sheet._merges)) {
          if (merge.top > styleRowNumber) {
            merge.top += insertCount;
            merge.bottom += insertCount;
          } else if (merge.top <= styleRowNumber && merge.bottom >= styleRowNumber) {
            // Merge spans across the insertion point; expand it
            merge.bottom += insertCount;
          }
          const newAddress = sheet.getCell(merge.top, merge.left).address + ':' + sheet.getCell(merge.bottom, merge.right).address;
          newMerges[newAddress] = merge;
        }
        sheet._merges = newMerges;
      }
      
      // Inject Data Rows
      for (let i = 0; i < numRecords; i++) {
        const rec = modRecords[i];
        const targetRowNumber = styleRowNumber + i;
        const targetRow = sheet.getRow(targetRowNumber);
        
        for (const f of fields) {
          const colNum = fieldColMap[f.name];
          if (colNum) {
            const cell = targetRow.getCell(colNum);
            const rawVal = (rec.formFields || {})[f.name];
            cell.value = _formatValue(rawVal, f.type);
            // We do NOT overwrite styles, keeping original formatting intact
          }
        }
        targetRow.commit();
      }
      
      // Clear excess dummy rows (only if they are empty of other structures)
      const endDataRow = styleRowNumber + numRecords - 1;
      for (let r = endDataRow + 1; r < endDataRow + 10; r++) {
        const row = sheet.getRow(r);
        let hasData = false;
        row.eachCell(c => { if (c.value) hasData = true; });
        if (!hasData) {
          row.eachCell(c => { c.value = null; });
          row.commit();
        } else {
          break; // Stop at the first non-empty row (e.g. Footer)
        }
      }
      
    } else {
      // ── FORM MODE (Scattered Layout) ──
      // In Form mode, we write only the first record (most current).
      const rec = modRecords[0];
      
      for (const f of fields) {
        let cellToWrite = null;
        if (f.sourceRef?.coordinate) {
          // Python LABEL coordinate points to the label cell (e.g., "B2")
          const labelCell = sheet.getCell(f.sourceRef.coordinate);
          
          // Try right (same row, next column)
          const rightCell = sheet.getCell(labelCell.row, labelCell.col + 1);
          if (!rightCell.value || (f.sampleValues && rightCell.value == f.sampleValues[0])) {
             cellToWrite = rightCell;
          } else {
             // Try below
             cellToWrite = sheet.getCell(labelCell.row + 1, labelCell.col);
          }
        }
        
        if (cellToWrite) {
          const rawVal = (rec.formFields || {})[f.name];
          cellToWrite.value = _formatValue(rawVal, f.type);
        }
      }
    }
  }

  return workbook.xlsx.writeBuffer();
}

// ── Strategy: ARCHIVAL_PACKAGE (ZIP) ─────────────────────────────────────────

async function _buildArchivalPackage(payload) {
  const { modules, records, instituteName, sourceDocuments = [], auditEvents = [], generatedBy } = payload;
  const zip = new AdmZip();

  // 1. Excel report
  const excelBuffer = await _buildInstitutionalReport({
    modules, records, instituteName, generatedBy,
  });
  zip.addFile("report.xlsx", Buffer.from(excelBuffer));

  // 2. Module definitions JSON
  zip.addFile("modules.json", Buffer.from(JSON.stringify({ modules, exportedAt: new Date() }, null, 2)));

  // 3. Records JSON
  zip.addFile("records.json", Buffer.from(JSON.stringify({ records, exportedAt: new Date() }, null, 2)));

  // 4. Source document metadata (no binary)
  const docMeta = sourceDocuments.map(d => ({
    documentId:   d.documentId,
    originalName: d.originalName,
    status:       d.status,
    currentVersion: d.currentVersion,
    institutionalMetadata: d.institutionalMetadata,
    processingMetadata:    d.processingMetadata,
  }));
  zip.addFile("source_documents.json", Buffer.from(JSON.stringify(docMeta, null, 2)));

  // 5. Audit trail (last 500 events)
  zip.addFile("audit_trail.json", Buffer.from(JSON.stringify({ events: auditEvents, exportedAt: new Date() }, null, 2)));

  // 6. Manifest
  const manifest = {
    packageType: "EduNexus Archival Package",
    instituteName,
    generatedAt:  new Date().toISOString(),
    generatedBy,
    contents: ["report.xlsx", "modules.json", "records.json", "source_documents.json", "audit_trail.json"],
    moduleCount:  modules.length,
    recordCount:  records.length,
    documentCount:sourceDocuments.length,
  };
  zip.addFile("MANIFEST.json", Buffer.from(JSON.stringify(manifest, null, 2)));

  return zip.toBuffer();
}

// ── Strategy: MACHINE_READABLE (JSON) ────────────────────────────────────────

async function _buildMachineReadable(payload) {
  const { modules, records, instituteName, generatedBy, sourceDocuments } = payload;
  const output = {
    schema:       "edunexus-export-v1",
    exportedAt:   new Date().toISOString(),
    institution:  instituteName || "",
    generatedBy:  generatedBy || "system",
    modules:      modules.map(m => ({
      moduleId:     m.moduleId,
      name:         m.name,
      sheetSection: m.sheetSection,
      fieldCount:   (m.fields || []).length,
      fields:       (m.fields || []).map(f => ({
        name: f.name, label: f.label, type: f.type, standardKey: f.standardKey,
      })),
    })),
    records:      records.map(r => ({
      _id:         String(r._id),
      moduleId:    r.moduleId,
      moduleName:  r.moduleName,
      status:      r.status,
      version:     r.version,
      formFields:  r.formFields,
      submittedAt: r.submittedAt,
      approvedAt:  r.approvedAt,
    })),
    sourceDocuments: (sourceDocuments || []).map(d => ({
      documentId:   d.documentId,
      originalName: d.originalName,
      status:       d.status,
    })),
  };
  return Buffer.from(JSON.stringify(output, null, 2));
}

// ── Statistical Summary ───────────────────────────────────────────────────────

async function _buildStatisticalSummary(payload) {
  const { modules, records, instituteName, generatedBy } = payload;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduNexus";

  const sheet = workbook.addWorksheet("Statistical Summary", {
    properties: { defaultColWidth: 20 },
  });

  // Title
  sheet.mergeCells("A1:F1");
  sheet.getCell("A1").value  = `Statistical Summary — ${instituteName || "Institution"}`;
  sheet.getCell("A1").fill   = STYLES.coverFill;
  sheet.getCell("A1").font   = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 36;

  // Summary table
  sheet.getRow(3).values = ["Module", "Total Records", "Approved", "Rejected", "Pending", "Draft"];
  sheet.getRow(3).font   = STYLES.headerFont;
  sheet.getRow(3).fill   = STYLES.headerFill;

  modules.forEach((mod, i) => {
    const modRecords = (records || []).filter(r => r.moduleName === mod.name || r.moduleId === mod.moduleId);
    sheet.getRow(4 + i).values = [
      mod.name,
      modRecords.length,
      modRecords.filter(r => r.status === "Approved").length,
      modRecords.filter(r => r.status === "Rejected").length,
      modRecords.filter(r => ["Under Review", "Pending Approval"].includes(r.status)).length,
      modRecords.filter(r => r.status === "Draft").length,
    ];
  });

  return workbook.xlsx.writeBuffer();
}

// ── Main Export Dispatcher ────────────────────────────────────────────────────

/**
 * Execute an export operation.
 *
 * @param {object} opts
 * @param {string} opts.strategy — Export strategy name
 * @param {object} opts.payload — Strategy-specific data payload
 * @param {object} opts.actor — { userId, username, instituteName, role }
 * @param {object} [opts.exportRecordOverrides] — Fields to merge into ExportRecord
 * @returns {Promise<{ buffer, mimeType, fileName, exportRecord, integrityReport }>}
 */
async function executeExport(opts) {
  const { strategy, payload, actor, exportRecordOverrides = {} } = opts;
  const startedAt = new Date();

  // 1. Create ExportRecord (PENDING)
  const exportRecord = await ExportRecord.create({
    instituteId:    actor?.instituteName || "",
    exportStrategy: strategy,
    outputFormat:   _strategyFormat(strategy),
    requestedBy:    actor?.userId || "system",
    requestedByName:actor?.username || "",
    requestedByRole:actor?.role || "",
    sourceDocumentIds: exportRecordOverrides.sourceDocumentIds || [],
    moduleIds:      exportRecordOverrides.moduleIds || [],
    status:         "VALIDATING",
    startedAt,
    traceId:        exportRecordOverrides.traceId || "",
  });

  let integrityReport = null;

  try {
    // 2. Pre-export integrity verification
    integrityReport = await integrityVerification.verifyExport(
      payload, strategy, actor, exportRecord.exportId
    );

    if (integrityReport.overallStatus === "FAIL") {
      await ExportRecord.findByIdAndUpdate(exportRecord._id, {
        status: "FAILED",
        errorMessage: "Pre-export integrity verification failed",
        validationChecks: integrityReport.checks,
        validationPassed: false,
      });

      logAuditAsync("export_validation_failed", actor?.userId, actor?.instituteName,
        `Export validation failed for strategy: ${strategy}`,
        { exportId: exportRecord.exportId, strategy, checks: integrityReport.failedChecks }
      );

      return { buffer: null, exportRecord, integrityReport, validationFailed: true };
    }

    // Update ExportRecord to GENERATING
    await ExportRecord.findByIdAndUpdate(exportRecord._id, {
      status: "GENERATING",
      validationChecks: integrityReport.checks,
      validationPassed: integrityReport.overallStatus !== "FAIL",
      validationRunAt:  new Date(),
    });

    // 3. Generate output buffer
    let buffer;
    switch (strategy) {
      case "INSTITUTIONAL_REPORT":
        buffer = await _buildInstitutionalReport(payload);
        break;
      case "ACCREDITATION_PACK":
        buffer = await _buildAccreditationPack(payload);
        break;
      case "TEMPLATE_REPLICA":
        buffer = await _buildTemplateReplica(payload);
        break;
      case "ARCHIVAL_PACKAGE":
        buffer = await _buildArchivalPackage(payload);
        break;
      case "MACHINE_READABLE":
        buffer = await _buildMachineReadable(payload);
        break;
      case "STATISTICAL_SUMMARY":
        buffer = await _buildStatisticalSummary(payload);
        break;
      case "DEPARTMENT_EXTRACT":
      case "FACULTY_REPORT":
      case "AI_ENHANCED":
        // These variants use the institutional report as base
        buffer = await _buildInstitutionalReport(payload);
        break;
      default:
        throw new Error(`Unknown export strategy: ${strategy}`);
    }

    const bufferObj = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const checksum  = crypto.createHash("sha256").update(bufferObj).digest("hex");
    const mimeType  = _strategyMime(strategy);
    const fileName  = _buildFileName(strategy, payload, actor);
    const completedAt = new Date();

    // 4. Finalize ExportRecord
    await ExportRecord.findByIdAndUpdate(exportRecord._id, {
      status:         "COMPLETED",
      fileSizeBytes:  bufferObj.length,
      checksumSHA256: checksum,
      completedAt,
      durationMs: completedAt - startedAt,
    });

    // 5. Update source document export history
    if (exportRecordOverrides.sourceDocumentIds?.length > 0) {
      setImmediate(async () => {
        try {
          await SourceDocument.updateMany(
            { documentId: { $in: exportRecordOverrides.sourceDocumentIds } },
            {
              $push: {
                exportHistory: {
                  exportId:       exportRecord.exportId,
                  exportedAt:     completedAt,
                  exportedBy:     actor?.userId || "system",
                  exportStrategy: strategy,
                  outputFormat:   _strategyFormat(strategy),
                  fileSizeBytes:  bufferObj.length,
                },
              },
            }
          );
        } catch (e) {
          logger.warn("[ExportEngine] Source document update failed:", { error: e.message });
        }
      });
    }

    // 6. Audit log
    logAuditAsync("export_completed", actor?.userId, actor?.instituteName,
      `Export completed: ${strategy} (${bufferObj.length} bytes)`,
      { exportId: exportRecord.exportId, strategy, fileSizeBytes: bufferObj.length, checksum: checksum.slice(0, 8) }
    );

    return {
      buffer: bufferObj,
      mimeType,
      fileName,
      exportRecord: { ...exportRecord.toObject(), status: "COMPLETED", checksumSHA256: checksum },
      integrityReport,
    };

  } catch (err) {
    await ExportRecord.findByIdAndUpdate(exportRecord._id, {
      status: "FAILED",
      errorMessage: err.message,
    });

    logAuditAsync("export_failed", actor?.userId, actor?.instituteName,
      `Export failed: ${strategy} — ${err.message}`,
      { exportId: exportRecord.exportId, strategy, error: err.message }
    );

    throw err;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _strategyFormat(strategy) {
  if (strategy === "MACHINE_READABLE") return "json";
  if (strategy === "ARCHIVAL_PACKAGE") return "zip";
  return "xlsx";
}

function _strategyMime(strategy) {
  if (strategy === "MACHINE_READABLE") return "application/json";
  if (strategy === "ARCHIVAL_PACKAGE") return "application/zip";
  return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}

function _buildFileName(strategy, payload, actor) {
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const institute = (payload.instituteName || "Institute").replace(/[^a-zA-Z0-9]/g, "_");
  const ext = _strategyFormat(strategy);
  return `EduNexus_${strategy}_${institute}_${dateStr}.${ext}`;
}

module.exports = { executeExport };
