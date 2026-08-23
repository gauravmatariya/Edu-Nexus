/**
 * services/excelAggregator.js
 *
 * Bundle Export Engine — Aggregates all module data and injects it into a
 * user-supplied Excel template using xlsx-populate for strict formatting
 * preservation.
 *
 * ABSOLUTE RULES (non-negotiable for NAAC/Government compliance):
 *  ✅ Only cell.value() writes are permitted.
 *  ❌ Never call cell.style(), cell.fill(), cell.font(), cell.border().
 *  ❌ Never call sheet.insertRow() — breaks merged cell coordinates.
 *  ✅ Write into existing pre-formatted slot rows only.
 *  ✅ Blank unused slots with cell.value(null) — styles are untouched.
 */

"use strict";

const XlsxPopulate = require("xlsx-populate");
const { Module } = require("../models/Module");
const ActivityRecord = require("../models/ActivityRecord");

// ── Value formatter ───────────────────────────────────────────────────────────

function _fmt(val, fieldType) {
  if (val === null || val === undefined || val === "") return null;
  if (fieldType === "date") {
    const d = new Date(val);
    if (!isNaN(d.getTime()))
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
  }
  if (fieldType === "month") {
    const d = new Date(val);
    if (!isNaN(d.getTime()))
      return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  }
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

// ── Safe cell text extractor ──────────────────────────────────────────────────

function _txt(v) {
  if (!v) return "";
  if (typeof v === "object" && v.richText) {
    return v.richText.map((r) => r.text || "").join("");
  }
  return String(v).trim();
}

// ── Main function ─────────────────────────────────────────────────────────────

/**
 * Aggregates all data from all modules in a bundle and injects it into the
 * provided Excel template. Returns a Buffer ready for HTTP streaming.
 *
 * @param {string} bundleId
 * @param {string} instituteName
 * @param {Buffer} templateBuffer  — raw .xlsx binary uploaded by user
 * @returns {Promise<Buffer>}
 */
async function aggregateAndInject(bundleId, instituteName, templateBuffer) {
  // ── 1. Fetch bundle modules ──
  const modules = await Module.find({ bundleId }).lean();
  if (modules.length === 0) {
    throw new Error("No modules found for this collection.");
  }
  const moduleIds = modules.map((m) => m.moduleId);

  // ── 2. Fetch submitted records ──
  const records = await ActivityRecord.find({
    moduleId: { $in: moduleIds },
    instituteId: instituteName,
    inRecycleBin: { $ne: true },
  }).lean();

  if (records.length === 0) {
    throw new Error("No submitted records found for this collection.");
  }

  // ── 3. Load workbook via xlsx-populate (XML-level, zero style serialization) ──
  const workbook = await XlsxPopulate.fromDataAsync(templateBuffer);

  // ── 4. Process each sheet ──
  for (const sheet of workbook.sheets()) {
    const usedRange = sheet.usedRange();
    if (!usedRange) continue;

    const lastRow = usedRange.endCell().rowNumber();
    const lastCol = usedRange.endCell().columnNumber();

    // Build snapshot of row values for header detection
    const rowSnapshots = []; // 0-indexed, rowSnapshots[r-1] = array of strings (1-indexed cols)
    for (let r = 1; r <= lastRow; r++) {
      const vals = [];
      for (let c = 1; c <= lastCol; c++) {
        try {
          vals[c] = _txt(sheet.cell(r, c).value());
        } catch {
          vals[c] = "";
        }
      }
      rowSnapshots.push({ rowNumber: r, vals });
    }

    // ── 5. Find the best header row for each module ──
    const headerMappings = [];

    for (const mod of modules) {
      if (!mod.fields || mod.fields.length === 0) continue;

      const modLabels = mod.fields.map((f) =>
        (f.label || f.name || "").toLowerCase().trim()
      );

      let bestRow = -1,
        bestScore = 0;

      for (const { rowNumber, vals } of rowSnapshots) {
        let score = 0;
        for (let c = 1; c < vals.length; c++) {
          const txt = (vals[c] || "").toLowerCase().trim();
          if (!txt) continue;
          if (modLabels.some((l) => l && (txt === l || txt.includes(l)))) {
            score++;
          }
        }
        const threshold = Math.min(2, modLabels.length);
        if (score >= threshold && score > bestScore) {
          bestScore = score;
          bestRow = rowNumber;
        }
      }

      if (bestRow > 0) {
        headerMappings.push({
          mod,
          headerRow: bestRow,
          headerVals: rowSnapshots[bestRow - 1].vals,
        });
      }
    }

    // Process bottom-to-top so row numbers above are unaffected
    headerMappings.sort((a, b) => b.headerRow - a.headerRow);

    for (const { mod, headerRow, headerVals } of headerMappings) {
      const modRecords = records.filter((r) => r.moduleId === mod.moduleId);
      if (modRecords.length === 0) continue;

      // ── 6. Build field→column map ──
      const colMap = {}; // fieldName → 1-indexed colNumber
      for (let c = 1; c < headerVals.length; c++) {
        const txt = (headerVals[c] || "").toLowerCase().trim();
        if (!txt) continue;
        const field = mod.fields.find(
          (f) =>
            (f.label && txt.includes(f.label.toLowerCase().trim())) ||
            (f.name && txt.includes(f.name.toLowerCase().trim()))
        );
        if (field && !colMap[field.name]) colMap[field.name] = c;
      }

      if (Object.keys(colMap).length === 0) continue;

      // ── 7. Count pre-formatted slot rows below the header ──
      // A slot row is one with no substantial text content (just borders/colors from the template).
      let slotCount = 0;
      for (let r = headerRow + 1; r <= Math.min(headerRow + 200, lastRow + 50); r++) {
        let hasSubstantial = false;
        for (let c = 1; c <= lastCol; c++) {
          try {
            const v = _txt(sheet.cell(r, c).value());
            if (v.length > 2 && isNaN(Number(v))) {
              hasSubstantial = true;
              break;
            }
          } catch {
            break;
          }
        }
        if (hasSubstantial) break;
        slotCount++;
      }
      // Always have at least 1 slot
      if (slotCount === 0) slotCount = 1;

      // ── 8. VALUE-ONLY INJECTION ───────────────────────────────────────────
      // ABSOLUTE RULE: ONLY cell.value() writes below this line.
      // Do NOT add .style(), .fill(), .font(), or .border() calls — ever.
      // ─────────────────────────────────────────────────────────────────────
      for (let i = 0; i < modRecords.length; i++) {
        const rec = modRecords[i];
        const formFields = rec.formFields || {};
        // Clamp to last slot — never overflow into the next template section
        const targetRow = headerRow + 1 + Math.min(i, slotCount - 1);

        for (const [fieldName, colNum] of Object.entries(colMap)) {
          const field = mod.fields.find((f) => f.name === fieldName);
          const rawVal = formFields[fieldName];
          try {
            // ── ONLY cell.value() — no style writes ──
            sheet.cell(targetRow, colNum).value(_fmt(rawVal, field?.type));
          } catch {
            /* merged cell or out-of-range — skip silently */
          }
        }
      }

      // ── 9. Clear unused slot rows (values only, styles fully preserved) ──
      if (slotCount > modRecords.length) {
        for (let i = modRecords.length; i < slotCount; i++) {
          const clearRow = headerRow + 1 + i;
          for (const colNum of Object.values(colMap)) {
            try {
              sheet.cell(clearRow, colNum).value(null);
            } catch {
              /* merged — skip */
            }
          }
        }
      }
    }
  }

  // ── 10. Output ──
  return workbook.outputAsync({ type: "nodebuffer" });
}

module.exports = { aggregateAndInject };
