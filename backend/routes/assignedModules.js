/**
 * routes/assignedModules.js
 *
 * Institute-isolated module assignment system.
 *
 * GET    /api/assigned-modules                         — user's assigned modules
 * GET    /api/assigned-modules/:id                     — single assignment detail
 * PUT    /api/assigned-modules/:id/progress            — save partial progress
 * PUT    /api/assigned-modules/:id/submit              — submit completed module
 * GET    /api/assigned-modules/admin/submissions       — admin: all submissions for institute
 * GET    /api/assigned-modules/admin/export            — admin: Excel export
 */

const router   = require("express").Router();
const ExcelJS  = require("exceljs");
const AssignedModule = require("../models/AssignedModule");

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { validateSubmission } = require("../services/validationService");

// ── Helpers ────────────────────────────────────────────────────────────────

function formatValue(val, fieldType) {
  if (val === undefined || val === null || val === "") return "";
  if (fieldType === "date" || fieldType === "month") {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      if (fieldType === "month")
        return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
    }
  }
  return String(val);
}

// ── Admin static routes first (before :id) ─────────────────────────────────

/**
 * GET /api/assigned-modules/admin/submissions
 * Returns all submitted AssignedModules for the admin's institute.
 * Optionally filter by ?moduleId=xxx
 */
router.get(
  "/admin/submissions",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { moduleId } = req.query;
      const page  = Math.max(1, parseInt(req.query.page)  || 1);
      const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
      const skip  = (page - 1) * limit;
      const query = { inRecycleBin: { $ne: true } };

      // Institute isolation
      if (req.user.role !== "super_admin" && req.user.role !== "university_admin") {
        query.instituteName = req.user.instituteName;
      }

      if (moduleId) query.moduleId = moduleId;

      const [submissions, total] = await Promise.all([
        AssignedModule.find(query)
          .sort({ submittedAt: -1, createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        AssignedModule.countDocuments(query),
      ]);

      res.json({
        success: true,
        submissions,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

/**
 * GET /api/assigned-modules/my/export
 * Generates an Excel file of the currently logged-in user's own module data.
 * Uses the exact same formatting as the admin export.
 * All modules (any status) are included so the user can see their progress.
 */
router.get("/my/export", authenticateToken, async (req, res) => {
  try {
    // Fetch ALL assignments for this user (all statuses)
    const assignments = await AssignedModule.find({ userId: req.user.userId, inRecycleBin: { $ne: true } })
      .sort({ createdAt: -1 })
      .lean();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "EduNexus Portal";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("My Module Data", {
      properties: { defaultColWidth: 18 },
      pageSetup: { orientation: "landscape", fitToPage: true },
    });

    const BORDER_THIN = {
      top: { style: "thin" }, left: { style: "thin" },
      bottom: { style: "thin" }, right: { style: "thin" },
    };

    const now = new Date();
    let currentRow = 1;

    // ── Report title ──
    const totalCols = 12;
    sheet.mergeCells(currentRow, 1, currentRow, totalCols);
    const titleCell = sheet.getRow(currentRow).getCell(1);
    const userName = req.user.name || req.user.userId || "User";
    titleCell.value = `My Module Data — ${userName}`;
    titleCell.font = { bold: true, size: 16, color: { argb: "FF1A1A2E" } };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F4C3" } };
    sheet.getRow(currentRow).height = 36;
    currentRow += 1;

    // ── Date row ──
    sheet.mergeCells(currentRow, 1, currentRow, totalCols);
    const dateCell = sheet.getRow(currentRow).getCell(1);
    dateCell.value = `Generated on: ${now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })} at ${now.toLocaleTimeString("en-IN")}`;
    dateCell.font = { italic: true, size: 10, color: { argb: "FF777777" } };
    dateCell.alignment = { horizontal: "center" };
    currentRow += 2;

    // ── Group by moduleId (preserving the same structure as admin export) ──
    const groupedByModule = {};
    for (const sub of assignments) {
      const key = sub.moduleId;
      if (!groupedByModule[key]) groupedByModule[key] = { info: sub, rows: [] };
      groupedByModule[key].rows.push(sub);
    }

    if (Object.keys(groupedByModule).length === 0) {
      // No data — write a placeholder
      sheet.mergeCells(currentRow, 1, currentRow, totalCols);
      const emptyCell = sheet.getRow(currentRow).getCell(1);
      emptyCell.value = "No module data found.";
      emptyCell.font = { size: 12, italic: true, color: { argb: "FF999999" } };
      emptyCell.alignment = { horizontal: "center" };
    }

    for (const [, { info, rows }] of Object.entries(groupedByModule)) {
      const fields    = info.moduleFields || [];
      const colLabels = ["Sr. No.", "Module Name", "Status", ...fields.map(f => f.label), "Assigned By", "Submitted At"];
      const colCount  = colLabels.length;

      // ── Module title row ──
      sheet.mergeCells(currentRow, 1, currentRow, colCount);
      const modTitleCell = sheet.getRow(currentRow).getCell(1);
      modTitleCell.value = `${info.moduleIcon || "📋"}  ${info.moduleName || info.moduleId}`;
      modTitleCell.font  = { bold: true, size: 13, color: { argb: "FF333333" } };
      modTitleCell.fill  = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD700" } };
      modTitleCell.alignment = { horizontal: "center", vertical: "middle" };
      modTitleCell.border = BORDER_THIN;
      sheet.getRow(currentRow).height = 30;
      currentRow += 1;

      // ── Header row ──
      const headerRow = sheet.getRow(currentRow);
      headerRow.height = 24;
      for (let c = 0; c < colCount; c++) {
        const cell = headerRow.getCell(c + 1);
        cell.value = colLabels[c];
        cell.font  = { bold: true, size: 11, color: { argb: "FF1A1A2E" } };
        cell.fill  = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD6EAF8" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = BORDER_THIN;
      }
      currentRow += 1;

      // ── Data rows ──
      if (rows.length === 0) {
        sheet.mergeCells(currentRow, 1, currentRow, colCount);
        const emptyCell = sheet.getRow(currentRow).getCell(1);
        emptyCell.value = "No data yet";
        emptyCell.font  = { size: 10, italic: true, color: { argb: "FF999999" } };
        emptyCell.alignment = { horizontal: "center" };
        emptyCell.border = BORDER_THIN;
        currentRow += 1;
      } else {
        for (let i = 0; i < rows.length; i++) {
          const sub     = rows[i];
          const dataRow = sheet.getRow(currentRow);
          dataRow.height = 20;
          const DATA_FONT = { size: 10, color: { argb: "FF333333" } };

          // Sr. No.
          dataRow.getCell(1).value = i + 1;
          dataRow.getCell(1).font  = DATA_FONT;
          dataRow.getCell(1).alignment = { horizontal: "center" };
          dataRow.getCell(1).border = BORDER_THIN;

          // Module Name
          dataRow.getCell(2).value = sub.moduleName || sub.moduleId || "";
          dataRow.getCell(2).font  = DATA_FONT;
          dataRow.getCell(2).border = BORDER_THIN;

          // Status
          const statusMap = { pending: "Pending", in_progress: "In Progress", submitted: "Submitted" };
          dataRow.getCell(3).value = statusMap[sub.status] || sub.status || "Pending";
          dataRow.getCell(3).font  = DATA_FONT;
          dataRow.getCell(3).alignment = { horizontal: "center" };
          dataRow.getCell(3).border = BORDER_THIN;

          // Field values
          for (let f = 0; f < fields.length; f++) {
            const field = fields[f];
            const cell  = dataRow.getCell(f + 4);
            cell.value  = formatValue((sub.formData || {})[field.name], field.type);
            cell.font   = DATA_FONT;
            cell.alignment = { vertical: "middle", wrapText: true };
            cell.border = BORDER_THIN;
          }

          // Assigned By
          const assignedByCell = dataRow.getCell(fields.length + 4);
          assignedByCell.value  = sub.assignedByName || sub.assignedBy || "";
          assignedByCell.font   = DATA_FONT;
          assignedByCell.border = BORDER_THIN;

          // Submitted At
          const lastCell = dataRow.getCell(fields.length + 5);
          lastCell.value  = sub.submittedAt ? new Date(sub.submittedAt).toLocaleString("en-IN") : "—";
          lastCell.font   = DATA_FONT;
          lastCell.border = BORDER_THIN;

          currentRow += 1;
        }
      }

      // ── Count row ──
      sheet.mergeCells(currentRow, 1, currentRow, colCount);
      const countCell = sheet.getRow(currentRow).getCell(1);
      countCell.value = `Total Records: ${rows.length}`;
      countCell.font  = { bold: true, size: 10, italic: true, color: { argb: "FF555555" } };
      countCell.alignment = { horizontal: "right" };
      currentRow += 3;
    }

    const dateStr  = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
    const safeName = (req.user.name || req.user.userId || "user").replace(/[^a-zA-Z0-9_-]/g, "_");
    const fileName = `My_Modules_${safeName}_${dateStr}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("My-export error:", err);
    res.status(500).json({ error: "Failed to export", details: err.message });
  }
});

/**
 * GET /api/assigned-modules/admin/export?moduleId=xxx
 * Generates an Excel file with all submissions for a module in the admin's institute.
 */
router.get(
  "/admin/export",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { moduleId } = req.query;
      const query = { status: "submitted", inRecycleBin: { $ne: true } };

      if (req.user.role !== "super_admin" && req.user.role !== "university_admin") {
        query.instituteName = req.user.instituteName;
      }
      if (moduleId) query.moduleId = moduleId;

      const submissions = await AssignedModule.find(query).sort({ submittedAt: -1 }).lean();

      const workbook = new ExcelJS.Workbook();
      workbook.creator = "EduNexus Portal";
      workbook.created = new Date();

      const sheet = workbook.addWorksheet("Module Submissions", {
        properties: { defaultColWidth: 18 },
        pageSetup: { orientation: "landscape", fitToPage: true },
      });

      // ── Title ──
      const groupedByModule = {};
      for (const sub of submissions) {
        const key = sub.moduleId;
        if (!groupedByModule[key]) groupedByModule[key] = { info: sub, rows: [] };
        groupedByModule[key].rows.push(sub);
      }

      let currentRow = 1;

      const BORDER_THIN = {
        top: { style: "thin" }, left: { style: "thin" },
        bottom: { style: "thin" }, right: { style: "thin" },
      };

      // Report title
      const totalCols = 12;
      sheet.mergeCells(currentRow, 1, currentRow, totalCols);
      const titleCell = sheet.getRow(currentRow).getCell(1);
      const instName = req.user.instituteName || "All Institutes";
      titleCell.value = `Module Submission Report — ${instName}`;
      titleCell.font = { bold: true, size: 16, color: { argb: "FF1A1A2E" } };
      titleCell.alignment = { horizontal: "center", vertical: "middle" };
      titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F4C3" } };
      sheet.getRow(currentRow).height = 36;
      currentRow += 1;

      // Date
      sheet.mergeCells(currentRow, 1, currentRow, totalCols);
      const dateCell = sheet.getRow(currentRow).getCell(1);
      const now = new Date();
      dateCell.value = `Generated on: ${now.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })} at ${now.toLocaleTimeString("en-IN")}`;
      dateCell.font = { italic: true, size: 10, color: { argb: "FF777777" } };
      dateCell.alignment = { horizontal: "center" };
      currentRow += 2;

      for (const [mId, { info, rows }] of Object.entries(groupedByModule)) {
        const fields = info.moduleFields || [];
        const colLabels = ["Sr. No.", "User Name", "Institute", ...fields.map(f => f.label), "Submitted At"];
        const colCount = colLabels.length;

        // Module title row
        sheet.mergeCells(currentRow, 1, currentRow, colCount);
        const modTitleCell = sheet.getRow(currentRow).getCell(1);
        modTitleCell.value = `${info.moduleIcon || "📋"}  ${info.moduleName || mId}`;
        modTitleCell.font = { bold: true, size: 13, color: { argb: "FF333333" } };
        modTitleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD700" } };
        modTitleCell.alignment = { horizontal: "center", vertical: "middle" };
        modTitleCell.border = BORDER_THIN;
        sheet.getRow(currentRow).height = 30;
        currentRow += 1;

        // Header row
        const headerRow = sheet.getRow(currentRow);
        headerRow.height = 24;
        for (let c = 0; c < colCount; c++) {
          const cell = headerRow.getCell(c + 1);
          cell.value = colLabels[c];
          cell.font = { bold: true, size: 11, color: { argb: "FF1A1A2E" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD6EAF8" } };
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.border = BORDER_THIN;
        }
        currentRow += 1;

        // Data rows
        if (rows.length === 0) {
          sheet.mergeCells(currentRow, 1, currentRow, colCount);
          const emptyCell = sheet.getRow(currentRow).getCell(1);
          emptyCell.value = "No submissions yet";
          emptyCell.font = { size: 10, italic: true, color: { argb: "FF999999" } };
          emptyCell.alignment = { horizontal: "center" };
          emptyCell.border = BORDER_THIN;
          currentRow += 1;
        } else {
          for (let i = 0; i < rows.length; i++) {
            const sub = rows[i];
            const dataRow = sheet.getRow(currentRow);
            dataRow.height = 20;
            const DATA_FONT = { size: 10, color: { argb: "FF333333" } };

            dataRow.getCell(1).value = i + 1;
            dataRow.getCell(1).font = DATA_FONT;
            dataRow.getCell(1).alignment = { horizontal: "center" };
            dataRow.getCell(1).border = BORDER_THIN;

            dataRow.getCell(2).value = sub.userName || sub.userId || "";
            dataRow.getCell(2).font = DATA_FONT;
            dataRow.getCell(2).border = BORDER_THIN;

            dataRow.getCell(3).value = sub.instituteName || "";
            dataRow.getCell(3).font = DATA_FONT;
            dataRow.getCell(3).border = BORDER_THIN;

            for (let f = 0; f < fields.length; f++) {
              const field = fields[f];
              const cell = dataRow.getCell(f + 4);
              cell.value = formatValue((sub.formData || {})[field.name], field.type);
              cell.font = DATA_FONT;
              cell.alignment = { vertical: "middle", wrapText: true };
              cell.border = BORDER_THIN;
            }

            const lastCell = dataRow.getCell(fields.length + 4);
            lastCell.value = sub.submittedAt
              ? new Date(sub.submittedAt).toLocaleString("en-IN")
              : "";
            lastCell.font = DATA_FONT;
            lastCell.border = BORDER_THIN;

            currentRow += 1;
          }
        }

        // Count row
        sheet.mergeCells(currentRow, 1, currentRow, colCount);
        const countCell = sheet.getRow(currentRow).getCell(1);
        countCell.value = `Total Submissions: ${rows.length}`;
        countCell.font = { bold: true, size: 10, italic: true, color: { argb: "FF555555" } };
        countCell.alignment = { horizontal: "right" };
        currentRow += 3;
      }

      if (Object.keys(groupedByModule).length === 0) {
        sheet.mergeCells(1, 1, 1, 6);
        sheet.getRow(1).getCell(1).value = "No submitted data found.";
      }

      const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
      const fileName = `Module_Submissions_${req.user.instituteName || "all"}_${dateStr}.xlsx`;

      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      console.error("Export error:", err);
      res.status(500).json({ error: "Failed to export", details: err.message });
    }
  }
);

/**
 * GET /api/assigned-modules/admin/export/template?moduleId=xxx
 * Exports data USING the original Template Memory (Phase 2 & 3: Format Preservation).
 * Downloads the original file filled with user data.
 */
router.get(
  "/admin/export/template",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { moduleId } = req.query;
      if (!moduleId) return res.status(400).json({ error: "moduleId is required" });

      const ModuleTemplate = require("../models/ModuleTemplate");
      const template = await ModuleTemplate.findOne({ moduleId });

      if (!template || !template.originalFileData) {
        return res.status(404).json({ error: "No template memory found for this module. Cannot preserve format." });
      }

      // If it's an Excel template, we can open it and append rows
      if (template.originalMimeType && template.originalMimeType.includes("spreadsheetml")) {
        const query = { status: "submitted", moduleId, inRecycleBin: { $ne: true } };
        if (req.user.role !== "super_admin" && req.user.role !== "university_admin") {
          query.instituteName = req.user.instituteName;
        }

        const submissions = await AssignedModule.find(query).sort({ submittedAt: 1 }).lean();
        
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(template.originalFileData);
        
        const sheet = workbook.worksheets[0]; // Assuming first sheet
        
        if (submissions.length > 0) {
          const fields = submissions[0].moduleFields || [];
          
          // Append each record to the end of the template sheet
          for (const sub of submissions) {
            const rowData = fields.map(f => formatValue((sub.formData || {})[f.name], f.type));
            // Add identifying info at the end of the row
            rowData.push(sub.userName || sub.userId);
            rowData.push(sub.instituteName);
            sheet.addRow(rowData);
          }
        }

        const dateStr = new Date().toISOString().split("T")[0];
        const fileName = `Preserved_Format_${moduleId}_${dateStr}.xlsx`;

        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        await workbook.xlsx.write(res);
        res.end();
      } else {
        // Not an excel file (e.g., PDF or DOCX template) - download the original raw template for now
        res.setHeader("Content-Type", template.originalMimeType || "application/octet-stream");
        res.setHeader("Content-Disposition", `attachment; filename="Original_Template_${template.originalFileName}"`);
        res.send(template.originalFileData);
      }
    } catch (err) {
      console.error("Template Export error:", err);
      res.status(500).json({ error: "Failed to export using template memory", details: err.message });
    }
  }
);

// ── User routes ─────────────────────────────────────────────────────────────

/**
 * GET /api/assigned-modules
 * Returns all modules assigned to the logged-in user, filtered by institute.
 */
router.get("/", authenticateToken, async (req, res) => {
  try {
    // Query only by userId — instituteName may differ between JWT and DB records
    // This prevents false "No modules assigned" due to instituteName mismatch
    // Lightweight list: exclude formData and moduleFields (large payloads)
    // These are loaded when fetching a single assignment by ID
    const assignments = await AssignedModule.find({
      userId: req.user.userId,
      inRecycleBin: { $ne: true },
    }, {
      formData: 0,
      moduleFields: 0,
    }).sort({ createdAt: -1 }).lean();

    res.json({ success: true, assignments });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/assigned-modules/:id
 * Returns one assignment (must belong to logged-in user or their institute admin).
 */
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const assignment = await AssignedModule.findById(req.params.id).lean();
    if (!assignment) return res.status(404).json({ success: false, message: "Assignment not found." });

    // Access control
    const isAdminRole = ["super_admin","university_admin","institute_admin","admin"].includes(req.user.role);
    const isOwner = assignment.userId === req.user.userId;
    const sameInstitute = assignment.instituteName === req.user.instituteName;

    if (!isOwner && !(isAdminRole && sameInstitute) && req.user.role !== "super_admin") {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    res.json({ success: true, assignment });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/assigned-modules/:id/progress
 * Save partial form data for an assigned module.
 */
router.put("/:id/progress", authenticateToken, async (req, res) => {
  try {
    const { formData } = req.body;
    const assignment = await AssignedModule.findById(req.params.id);
    if (!assignment) return res.status(404).json({ success: false, message: "Assignment not found." });
    if (assignment.userId !== req.user.userId)
      return res.status(403).json({ success: false, message: "Unauthorized." });
    if (assignment.status === "submitted")
      return res.status(400).json({ success: false, message: "This module has already been submitted." });

    assignment.formData = formData || {};
    assignment.status = "in_progress";
    await assignment.save();

    res.json({ success: true, message: "Progress saved.", assignment });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/assigned-modules/:id/submit
 * Submit a completed module. Sets status → submitted.
 */
router.put("/:id/submit", authenticateToken, async (req, res) => {
  try {
    const { formData } = req.body;
    const assignment = await AssignedModule.findById(req.params.id);
    if (!assignment) return res.status(404).json({ success: false, message: "Assignment not found." });
    if (assignment.userId !== req.user.userId)
      return res.status(403).json({ success: false, message: "Unauthorized." });
    if (assignment.status === "submitted")
      return res.status(400).json({ success: false, message: "Already submitted." });

    assignment.formData    = formData || {};
    assignment.status      = "submitted";
    assignment.submittedAt = new Date();
    await assignment.save();

    // ── Intelligent Validation ────────────────────────────────────────────────
    let warnings = [];
    try {
      const instituteId = req.user.instituteName || "";
      warnings = await validateSubmission(
        assignment.formData,
        assignment.moduleFields || [],
        instituteId,
        req.user.userId
      );
    } catch (valErr) {
      console.error("Validation error (non-blocking):", valErr);
    }

    res.json({ success: true, message: "Module submitted successfully.", assignment, warnings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
