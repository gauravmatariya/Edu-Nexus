/**
 * routes/exportReport.js — Dynamic Excel Report Export
 *
 * GET /api/export/report
 *   → Generates a single, professionally styled Excel file containing
 *     every module's data in structured sections on one sheet.
 *
 * Uses ExcelJS for full formatting control (backgrounds, borders, fonts,
 * column widths, merged title rows, etc.).
 *
 * Data is ALWAYS fetched fresh from the database (never cached).
 */

const router = require("express").Router();
const ExcelJS = require("exceljs");
const { Module } = require("../models/Module");
const ActivityRecord = require("../models/ActivityRecord");
const { User } = require("../models/User");
const { authenticateToken } = require("../middleware/auth");

// ── Shared style tokens ──────────────────────────────────────────────────

const BORDER_THIN = {
  top: { style: "thin" },
  left: { style: "thin" },
  bottom: { style: "thin" },
  right: { style: "thin" },
};

const TITLE_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFFD700" }, // Gold / Yellow
};

const HEADER_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFD6EAF8" }, // Light blue
};

const TITLE_FONT = { bold: true, size: 13, color: { argb: "FF333333" } };
const HEADER_FONT = { bold: true, size: 11, color: { argb: "FF1A1A2E" } };
const DATA_FONT = { size: 10, color: { argb: "FF333333" } };

// ── Helper: format any date-like value ────────────────────────────────────

function formatValue(val, fieldType) {
  if (val === undefined || val === null || val === "") return "";
  if (fieldType === "date" || fieldType === "month") {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      if (fieldType === "month") {
        return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      }
      return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
    }
  }
  return String(val);
}

// ── GET /api/export/report ────────────────────────────────────────────────

router.get(
  "/report",
  authenticateToken,
  async (req, res) => {
    try {
      // 1. Fetch modules from DB — scoped to caller's institute for institute_admin
      const userRole = req.user.role;
      let moduleQuery = { inRecycleBin: { $ne: true } };
      if (userRole === "institute_admin" && req.user.instituteName) {
        moduleQuery = {
          $or: [
            { isDefault: true },
            { instituteName: req.user.instituteName },
          ],
        };
      }
      const allModules = await Module.find(moduleQuery).sort({ createdAt: 1 }).lean();

      // 2. Role-based filtering: faculty only sees faculty modules, students only sees student modules
      //    Admin / Super Admin see everything.
      const modules = allModules.filter((m) => {
        if (["admin", "super_admin", "institute_admin", "university_admin"].includes(userRole)) return true;
        return m.role_access && m.role_access.includes(userRole);
      });

      // 3. Fetch the user info for the file name
      const user = await User.findById(req.user.userId, { name: 1, role: 1 }).lean();
      const userName = (user?.name || "User").replace(/[^a-zA-Z0-9]/g, "_");

      // 4. Fetch ALL records for this user (fresh — no cache)
      const allRecords = await ActivityRecord.find({ userUUID: req.user.userId, inRecycleBin: { $ne: true } })
        .sort({ createdAt: 1 })
        .lean();

      // Group records by moduleName
      const recordsByModule = {};
      for (const rec of allRecords) {
        if (!recordsByModule[rec.moduleName]) recordsByModule[rec.moduleName] = [];
        recordsByModule[rec.moduleName].push(rec);
      }

      // 5. Build the Excel workbook
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Academic Data Portal";
      workbook.created = new Date();

      const sheet = workbook.addWorksheet("Faculty Report", {
        properties: { defaultColWidth: 18 },
        pageSetup: { orientation: "landscape", fitToPage: true },
      });

      let currentRow = 1;

      // ── Report Title ──
      const reportTitleRow = sheet.getRow(currentRow);
      const totalCols = 10; // We'll merge across this many columns for the title
      sheet.mergeCells(currentRow, 1, currentRow, totalCols);
      const titleCell = reportTitleRow.getCell(1);
      titleCell.value = `Academic Activity Report — ${userName}`;
      titleCell.font = { bold: true, size: 16, color: { argb: "FF1A1A2E" } };
      titleCell.alignment = { horizontal: "center", vertical: "middle" };
      titleCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF0F4C3" }, // Pale lime
      };
      reportTitleRow.height = 36;
      currentRow += 1;

      // Date row
      const dateRow = sheet.getRow(currentRow);
      sheet.mergeCells(currentRow, 1, currentRow, totalCols);
      const dateCell = dateRow.getCell(1);
      const now = new Date();
      dateCell.value = `Generated on: ${now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })} at ${now.toLocaleTimeString("en-IN")}`;
      dateCell.font = { italic: true, size: 10, color: { argb: "FF777777" } };
      dateCell.alignment = { horizontal: "center" };
      currentRow += 2; // blank row

      // ── Iterate each module ─────────────────────────────────────────────
      for (const mod of modules) {
        const records = recordsByModule[mod.name] || [];
        const fields = mod.fields || [];

        // Column definitions: Sr No + each field's label
        const colLabels = ["Sr. No.", ...fields.map((f) => f.label)];
        const colCount = colLabels.length;

        // ── Module Title Row (Yellow) ──
        const titleRowNum = currentRow;
        sheet.mergeCells(titleRowNum, 1, titleRowNum, colCount);
        const modTitleRow = sheet.getRow(titleRowNum);
        const modTitleCell = modTitleRow.getCell(1);
        modTitleCell.value = `${mod.icon || "📋"}  ${mod.name}`;
        modTitleCell.font = TITLE_FONT;
        modTitleCell.fill = TITLE_FILL;
        modTitleCell.alignment = { horizontal: "center", vertical: "middle" };
        modTitleCell.border = BORDER_THIN;
        modTitleRow.height = 30;
        currentRow += 1;

        // ── Column Header Row (Light Blue) ──
        const headerRowNum = currentRow;
        const headerRow = sheet.getRow(headerRowNum);
        headerRow.height = 24;
        for (let c = 0; c < colCount; c++) {
          const cell = headerRow.getCell(c + 1);
          cell.value = colLabels[c];
          cell.font = HEADER_FONT;
          cell.fill = HEADER_FILL;
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.border = BORDER_THIN;
        }
        currentRow += 1;

        // ── Data Rows ──
        if (records.length === 0) {
          // Empty-state row
          sheet.mergeCells(currentRow, 1, currentRow, colCount);
          const emptyCell = sheet.getRow(currentRow).getCell(1);
          emptyCell.value = "No records available";
          emptyCell.font = { size: 10, italic: true, color: { argb: "FF999999" } };
          emptyCell.alignment = { horizontal: "center", vertical: "middle" };
          emptyCell.border = BORDER_THIN;
          currentRow += 1;
        } else {
          for (let i = 0; i < records.length; i++) {
            const rec = records[i];
            const formFields = rec.formFields || {};
            const dataRow = sheet.getRow(currentRow);
            dataRow.height = 20;

            // Sr. No.
            const srCell = dataRow.getCell(1);
            srCell.value = i + 1;
            srCell.font = DATA_FONT;
            srCell.alignment = { horizontal: "center", vertical: "middle" };
            srCell.border = BORDER_THIN;

            // Each field
            for (let f = 0; f < fields.length; f++) {
              const field = fields[f];
              const cell = dataRow.getCell(f + 2);
              cell.value = formatValue(formFields[field.name], field.type);
              cell.font = DATA_FONT;
              cell.alignment = { vertical: "middle", wrapText: true };
              cell.border = BORDER_THIN;
            }

            currentRow += 1;
          }
        }

        // Record count below the table
        const countRowNum = currentRow;
        sheet.mergeCells(countRowNum, 1, countRowNum, colCount);
        const countCell = sheet.getRow(countRowNum).getCell(1);
        countCell.value = `Total Records: ${records.length}`;
        countCell.font = { bold: true, size: 10, italic: true, color: { argb: "FF555555" } };
        countCell.alignment = { horizontal: "right" };
        currentRow += 3; // 2 blank rows before next module

        // ── Auto-fit column widths for this section ──
        for (let c = 0; c < colCount; c++) {
          const existingWidth = sheet.getColumn(c + 1).width || 10;
          const headerLen = (colLabels[c] || "").length;
          let maxDataLen = headerLen;
          for (const rec of records) {
            const fld = fields[c - 1]; // c=0 is Sr.No
            if (c === 0) {
              maxDataLen = Math.max(maxDataLen, 6);
            } else if (fld) {
              const val = formatValue((rec.formFields || {})[fld.name], fld.type);
              maxDataLen = Math.max(maxDataLen, val.length);
            }
          }
          const desiredWidth = Math.min(Math.max(maxDataLen + 4, 12), 50);
          sheet.getColumn(c + 1).width = Math.max(existingWidth, desiredWidth);
        }
      }

      // 6. Stream the workbook as a download
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const fileName = `Faculty_Report_${dateStr}.xlsx`;

      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      console.error("Export report error:", err);
      res.status(500).json({ error: "Failed to generate report", details: err.message });
    }
  }
);

module.exports = router;
