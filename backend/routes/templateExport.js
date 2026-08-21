/**
 * routes/templateExport.js — Export filled data in the original template format.
 *
 * POST /api/modules/:moduleId/export-template
 *   Accepts form data values and merges them into the stored template.
 *   Returns the filled document as a downloadable file.
 *
 * Supports: XLSX, CSV, DOCX (text-based fill), and fallback to XLSX generation.
 */

const express = require("express");
const router = express.Router();
const XLSX = require("xlsx");

const { authenticateToken } = require("../middleware/auth");
const ModuleTemplate = require("../models/ModuleTemplate");
const Module = require("../models/Module");

// ── POST /api/modules/:moduleId/export-template ─────────────────────────────
router.post(
  "/:moduleId/export-template",
  authenticateToken,
  async (req, res) => {
    try {
      const { moduleId } = req.params;
      const { formData, format } = req.body; // format: "original" | "xlsx" | "csv"

      if (!formData || typeof formData !== "object") {
        return res.status(400).json({ error: "formData is required." });
      }

      // Get module definition
      const mod = await Module.findOne({ moduleId }).lean();
      if (!mod) {
        return res.status(404).json({ error: "Module not found." });
      }

      // Get template (if exists)
      const template = await ModuleTemplate.findOne({ moduleId }).lean();

      // ── Strategy: If original template is XLSX/CSV, fill into the template ──
      if (template && template.originalFileData && format === "original") {
        const mime = template.originalMimeType || "";
        const originalName = template.originalFileName || `${mod.name}.xlsx`;

        // XLSX/XLS/ODS — open the original workbook, find and fill data cells
        if (
          mime.includes("spreadsheet") ||
          mime.includes("excel") ||
          originalName.match(/\.(xlsx|xls|ods)$/i)
        ) {
          try {
            const workbook = XLSX.read(template.originalFileData, { type: "buffer" });
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];

            // Find empty cells or cells that match field labels, then fill
            if (mod.fields && mod.fields.length > 0) {
              const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");

              // Strategy: Look for label cells and fill the adjacent cell
              for (let R = range.s.r; R <= range.e.r; R++) {
                for (let C = range.s.c; C <= range.e.c; C++) {
                  const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
                  const cell = sheet[cellAddr];
                  if (!cell) continue;

                  const cellValue = String(cell.v || "").trim().toLowerCase();

                  // Check if this cell matches any field label
                  for (const field of mod.fields) {
                    const labelLower = (field.label || field.name || "").toLowerCase().trim();
                    if (cellValue === labelLower || cellValue.includes(labelLower)) {
                      // Fill the cell to the RIGHT of the label
                      const fillAddr = XLSX.utils.encode_cell({ r: R, c: C + 1 });
                      const fillValue = formData[field.name] || "";
                      sheet[fillAddr] = { t: "s", v: fillValue };

                      // Expand range if needed
                      if (C + 1 > range.e.c) {
                        range.e.c = C + 1;
                        sheet["!ref"] = XLSX.utils.encode_range(range);
                      }
                      break;
                    }
                  }
                }
              }
            }

            const outputBuffer = XLSX.write(workbook, {
              type: "buffer",
              bookType: originalName.match(/\.xls$/i) ? "xls" : "xlsx",
            });

            const ext = originalName.match(/\.xls$/i) ? "xls" : "xlsx";
            const outName = `${mod.name}_filled.${ext}`;

            res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
            res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(outName)}"`);
            return res.send(Buffer.from(outputBuffer));
          } catch (xlsErr) {
            console.error("[TemplateExport] XLSX fill error:", xlsErr.message);
            // Fall through to generic XLSX generation
          }
        }

        // CSV — parse original, fill data, re-generate
        if (mime.includes("csv") || originalName.match(/\.csv$/i)) {
          try {
            const csvText = template.originalFileData.toString("utf-8");
            const workbook = XLSX.read(csvText, { type: "string" });
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];

            // Same fill logic as XLSX
            if (mod.fields && mod.fields.length > 0) {
              const range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
              for (let R = range.s.r; R <= range.e.r; R++) {
                for (let C = range.s.c; C <= range.e.c; C++) {
                  const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
                  const cell = sheet[cellAddr];
                  if (!cell) continue;
                  const cellValue = String(cell.v || "").trim().toLowerCase();
                  for (const field of mod.fields) {
                    const labelLower = (field.label || field.name || "").toLowerCase().trim();
                    if (cellValue === labelLower || cellValue.includes(labelLower)) {
                      const fillAddr = XLSX.utils.encode_cell({ r: R, c: C + 1 });
                      sheet[fillAddr] = { t: "s", v: formData[field.name] || "" };
                      break;
                    }
                  }
                }
              }
            }

            const csvOutput = XLSX.utils.sheet_to_csv(sheet);
            res.setHeader("Content-Type", "text/csv");
            res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(mod.name + '_filled.csv')}"`);
            return res.send(csvOutput);
          } catch (csvErr) {
            console.error("[TemplateExport] CSV fill error:", csvErr.message);
          }
        }

        // DOCX/DOC/PDF/TXT — For non-spreadsheet formats, return original file with data appended as a sheet
        // Since we can't reliably edit binary DOCX/PDF on the server without heavy deps,
        // we generate a clean XLSX with the data in the original's field structure
      }

      // ── Fallback / General: Generate XLSX/CSV with module field structure ──
      const wb = XLSX.utils.book_new();
      const rows = [];

      // Header row with field labels
      const headers = (mod.fields || []).map(f => f.label || f.name);
      rows.push(headers);

      // ── Smart Data Preservation: use importedRecords if available ──
      // This ensures the exported file has the same data as the originally imported file.
      if (mod.hasImportedData && Array.isArray(mod.importedRecords) && mod.importedRecords.length > 0) {
        for (const record of mod.importedRecords) {
          // Map record values to the module's field order by label
          const dataRow = (mod.fields || []).map(f => {
            const byLabel = record[f.label];
            const byName  = record[f.name];
            const fromForm = formData ? (formData[f.name] || "") : "";
            // Prefer formData override, then importedRecord value
            return fromForm || byLabel || byName || "";
          });
          rows.push(dataRow);
        }
      } else {
        // Standard single-row export with formData values
        const dataRow = (mod.fields || []).map(f => (formData && formData[f.name]) || "");
        rows.push(dataRow);
      }

      const ws = XLSX.utils.aoa_to_sheet(rows);

      // Auto-size columns based on widest value
      const colWidths = headers.map((h, colIdx) => {
        let maxLen = h.length;
        for (let ri = 1; ri < rows.length; ri++) {
          const cellLen = String(rows[ri][colIdx] || "").length;
          if (cellLen > maxLen) maxLen = cellLen;
        }
        return { wch: Math.max(maxLen, 10) + 4 };
      });
      ws["!cols"] = colWidths;

      XLSX.utils.book_append_sheet(wb, ws, mod.name.substring(0, 31));

      const outputFormat = format === "csv" ? "csv" : "xlsx";
      const outBuffer = XLSX.write(wb, { type: "buffer", bookType: outputFormat });
      const outName = `${mod.name}_export.${outputFormat}`;

      if (outputFormat === "csv") {
        res.setHeader("Content-Type", "text/csv");
      } else {
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      }
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(outName)}"`);
      return res.send(Buffer.from(outBuffer));

    } catch (err) {
      console.error("[TemplateExport] Export failed:", err.message);
      return res.status(500).json({ error: err.message || "Export failed." });
    }
  }
);

module.exports = router;
