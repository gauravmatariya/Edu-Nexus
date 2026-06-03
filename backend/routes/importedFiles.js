/**
 * routes/importedFiles.js — REST API for the AI-Powered Excel Manager.
 *
 * Endpoints:
 *  POST   /api/imported-files/upload       — Upload + AI analysis
 *  GET    /api/imported-files              — List all stored files (paginated)
 *  GET    /api/imported-files/:id          — Get single file with full data
 *  DELETE /api/imported-files/:id          — Delete a file
 *  GET    /api/imported-files/:id/export   — Export as xlsx or csv
 */

const express = require("express");
const router  = express.Router();
const multer  = require("multer");
const XLSX    = require("xlsx");
const path    = require("path");

const ImportedFile = require("../models/ImportedFile");
const { authenticateToken } = require("../middleware/auth");
const { detectModules, cleanData } = require("../services/moduleDetector");

// ── Multer for file uploads (memory storage) ───────────────────────────────

const ALLOWED_EXTENSIONS = new Set([".xlsx", ".xls", ".csv", ".json", ".tsv"]);
const ALLOWED_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // xlsx
  "application/vnd.ms-excel",                                         // xls
  "text/csv",                                                          // csv
  "application/csv",                                                   // csv alt
  "application/json",                                                  // json
  "text/tab-separated-values",                                         // tsv
  "application/octet-stream",                                          // generic binary (fallback)
]);

const fileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXTENSIONS.has(ext) || ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.originalname}. Accepted: .xlsx, .csv, .json, .tsv`));
    }
  },
});

// ── Helper: parse uploaded file buffer into { headers, rows } ──────────────

function parseFileBuffer(buffer, originalName) {
  const ext = path.extname(originalName).toLowerCase();

  if (ext === ".json") {
    // JSON array of objects
    const text = buffer.toString("utf8");
    const jsonData = JSON.parse(text);

    if (!Array.isArray(jsonData)) {
      throw new Error("JSON file must contain an array of objects");
    }
    if (jsonData.length === 0) {
      throw new Error("JSON file is empty");
    }

    // Extract headers from keys of first object
    const headers = Object.keys(jsonData[0]);
    const rows = jsonData.map(obj => headers.map(h => obj[h]));
    return { headers, rows };
  }

  if (ext === ".csv" || ext === ".tsv") {
    // Use xlsx library to parse CSV/TSV
    const workbook = XLSX.read(buffer, { type: "buffer", raw: false });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });

    if (data.length < 1) throw new Error("File is empty");

    const headers = data[0].map(h => String(h || "").trim());
    const rows = data.slice(1);
    return { headers, rows };
  }

  // Excel files (.xlsx, .xls)
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
  const sheetName = workbook.SheetNames[0]; // Use first sheet
  const sheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });

  if (data.length < 1) throw new Error("Excel file is empty");

  // Find the header row (first non-empty row)
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(data.length, 10); i++) {
    const nonEmpty = data[i].filter(cell => cell !== "" && cell != null).length;
    if (nonEmpty >= 2) {
      headerRowIndex = i;
      break;
    }
  }

  const headers = data[headerRowIndex].map(h => String(h || "").trim());
  const rows = data.slice(headerRowIndex + 1);
  return { headers, rows };
}

// ── Helper: get file extension without dot ─────────────────────────────────

function getFileType(originalName) {
  return path.extname(originalName).toLowerCase().replace(".", "") || "unknown";
}

// ═══════════════════════════════════════════════════════════════════════════
// ROUTES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * POST /upload — Upload a file, AI-analyze it, and store.
 */
router.post("/upload", authenticateToken, fileUpload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    console.log(`[AI Import] Processing file: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)} KB)`);

    // 1. Parse the file
    let parsed;
    try {
      parsed = parseFileBuffer(req.file.buffer, req.file.originalname);
    } catch (parseErr) {
      console.error("[AI Import] Parse error:", parseErr.message);
      return res.status(400).json({ error: `Failed to parse file: ${parseErr.message}` });
    }

    // 2. Clean the data
    const { headers, rows } = cleanData(parsed.headers, parsed.rows);

    if (headers.length === 0) {
      return res.status(400).json({ error: "No columns detected in file" });
    }

    console.log(`[AI Import] Parsed ${rows.length} rows, ${headers.length} columns`);

    // 3. AI module detection
    const { modules, columnTypes } = detectModules(headers, rows);
    console.log(`[AI Import] Detected ${modules.length} modules:`, modules.map(m => m.name));

    // 4. Build raw data as array of objects for full-fidelity storage
    const rawData = rows.map(row => {
      const obj = {};
      for (let ci = 0; ci < headers.length; ci++) {
        obj[headers[ci]] = row[ci] !== undefined ? row[ci] : "";
      }
      return obj;
    });

    // 5. Store in database
    const doc = new ImportedFile({
      fileName:        path.parse(req.file.originalname).name,
      originalName:    req.file.originalname,
      fileType:        getFileType(req.file.originalname),
      uploadedBy:      req.user.username,
      uploadedByUserId: req.user.userId.toString(),
      totalRecords:    rows.length,
      totalColumns:    headers.length,
      detectedModules: modules,
      columnHeaders:   headers,
      rawData:         rawData,
      fileSize:        req.file.size,
    });
         
    await doc.save();
    console.log(`[AI Import] Saved file "${doc.fileName}" (ID: ${doc._id})`);

    // 6. Return response (without full rawData for performance)
    res.json({
      message: "File uploaded and analyzed successfully",
      file: {
        id:              doc._id,
        fileName:        doc.fileName,
        originalName:    doc.originalName,
        fileType:        doc.fileType,
        uploadedBy:      doc.uploadedBy,
        uploadedAt:      doc.uploadedAt,
        totalRecords:    doc.totalRecords,
        totalColumns:    doc.totalColumns,
        detectedModules: doc.detectedModules,
        columnHeaders:   doc.columnHeaders,
        columnTypes:     columnTypes,
        fileSize:        doc.fileSize,
        preview:         rawData.slice(0, 10), // First 10 rows for preview
      },
    });
  } catch (err) {
    console.error("[AI Import] Error:", err);
    res.status(500).json({ error: "Internal server error during file processing" });
  }
});

/**
 * GET / — List all stored files (without rawData for performance).
 * Query params: page, limit
 */
router.get("/", authenticateToken, async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip  = (page - 1) * limit;

    const { role, userId, username } = req.user;
    console.log(`[Data Isolation] GET /imported-files | user=${userId} (${username}) role=${role}`);

    // Admin/super_admin can see all files; everyone else only their own
    const query = (role === "super_admin" || role === "admin")
      ? {}
      : { uploadedByUserId: userId.toString() };

    const [files, total] = await Promise.all([
      ImportedFile.find(query, { rawData: 0 }) // Exclude rawData for listing
        .sort({ uploadedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ImportedFile.countDocuments(query),
    ]);

    res.json({
      files,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error("[AI Files] List error:", err);
    res.status(500).json({ error: "Failed to fetch files" });
  }
});

/**
 * GET /:id — Get a single file with FULL data (including rawData).
 * Supports pagination of rawData via ?dataPage=1&dataLimit=50
 */
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const doc = await ImportedFile.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: "File not found" });

    const { role, userId, username } = req.user;
    console.log(`[Data Isolation] GET /imported-files/${req.params.id} | user=${userId} (${username}) role=${role}`);

    // Ownership check: only owner or admin can access
    const isOwner = doc.uploadedByUserId
      ? doc.uploadedByUserId === userId.toString()
      : doc.uploadedBy === username;  // fallback for legacy records
    const isAdmin = (role === "super_admin" || role === "admin");

    if (!isOwner && !isAdmin) {
      console.warn(`[Security] User ${userId} attempted to access file ${req.params.id} owned by ${doc.uploadedByUserId || doc.uploadedBy}`);
      return res.status(403).json({ error: "Access denied." });
    }

    // Paginate rawData for large files
    const dataPage  = Math.max(1, parseInt(req.query.dataPage) || 1);
    const dataLimit = Math.min(500, Math.max(1, parseInt(req.query.dataLimit) || 50));
    const dataStart = (dataPage - 1) * dataLimit;

    const totalDataRecords = (doc.rawData || []).length;
    const paginatedData = (doc.rawData || []).slice(dataStart, dataStart + dataLimit);

    res.json({
      ...doc,
      rawData: paginatedData,
      dataPagination: {
        page: dataPage,
        limit: dataLimit,
        total: totalDataRecords,
        totalPages: Math.ceil(totalDataRecords / dataLimit),
      },
    });
  } catch (err) {
    console.error("[AI Files] Get error:", err);
    res.status(500).json({ error: "Failed to fetch file" });
  }
});

/**
 * PUT /:id/row/:rowIndex — Update a single row in an imported file.
 */
router.put("/:id/row/:rowIndex", authenticateToken, async (req, res) => {
  try {
    const doc = await ImportedFile.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found" });

    const { role, userId, username } = req.user;
    // Ownership check: only owner or admin can edit
    const isOwner = doc.uploadedByUserId
      ? doc.uploadedByUserId === userId.toString()
      : doc.uploadedBy === username;
    const isAdmin = (role === "super_admin" || role === "admin");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied." });
    }

    const rowIndex = parseInt(req.params.rowIndex);
    if (rowIndex < 0 || rowIndex >= (doc.rawData ? doc.rawData.length : 0)) {
      return res.status(400).json({ error: "Invalid row index" });
    }

    if (!doc.rawData) doc.rawData = [];
    doc.rawData[rowIndex] = req.body.row;
    doc.markModified("rawData");
    await doc.save();

    res.json({ message: "Row updated successfully" });
  } catch (err) {
    console.error("[AI Files] Update row error:", err);
    res.status(500).json({ error: "Failed to update row" });
  }
});

/**
 * PUT /:id/schema — Update column definitions (add, delete, rename).
 */
router.put("/:id/schema", authenticateToken, async (req, res) => {
  try {
    const doc = await ImportedFile.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found" });

    const { role, userId, username } = req.user;
    const isOwner = doc.uploadedByUserId ? doc.uploadedByUserId === userId.toString() : doc.uploadedBy === username;
    const isAdmin = (role === "super_admin" || role === "admin");

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied." });
    }

    const { actions } = req.body; 
    // actions: [{ type: "add", header: "H" }, { type: "delete", header: "H" }, { type: "rename", oldHeader: "H", newHeader: "N" }]
    if (!actions || !Array.isArray(actions)) return res.status(400).json({ error: "Invalid actions" });

    let headers = [...(doc.columnHeaders || [])];
    let rawData = [...(doc.rawData || [])];

    for (const action of actions) {
      if (action.type === "add" && action.header) {
        if (!headers.includes(action.header)) headers.push(action.header);
        rawData.forEach(row => row[action.header] = "");
      } else if (action.type === "delete" && action.header) {
        headers = headers.filter(h => h !== action.header);
        rawData.forEach(row => delete row[action.header]);
      } else if (action.type === "rename" && action.oldHeader && action.newHeader) {
        const idx = headers.indexOf(action.oldHeader);
        if (idx !== -1) {
          headers[idx] = action.newHeader;
          rawData.forEach(row => {
            row[action.newHeader] = row[action.oldHeader];
            delete row[action.oldHeader];
          });
        }
      }
    }

    doc.columnHeaders = headers;
    doc.rawData = rawData;
    doc.markModified("columnHeaders");
    doc.markModified("rawData");
    await doc.save();

    res.json({ message: "Schema updated successfully", columnHeaders: headers });
  } catch (err) {
    console.error("[AI Files] Schema update error:", err);
    res.status(500).json({ error: "Failed to update schema" });
  }
});

/**
 * DELETE /:id — Delete a stored file.
 */
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const doc = await ImportedFile.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found" });

    const { role, userId, username } = req.user;
    console.log(`[Data Isolation] DELETE /imported-files/${req.params.id} | user=${userId} (${username}) role=${role}`);

    // Ownership check: only owner or admin can delete
    const isOwner = doc.uploadedByUserId
      ? doc.uploadedByUserId === userId.toString()
      : doc.uploadedBy === username;
    const isAdmin = (role === "super_admin" || role === "admin");

    if (!isOwner && !isAdmin) {
      console.warn(`[Security] User ${userId} attempted to delete file ${req.params.id} owned by ${doc.uploadedByUserId || doc.uploadedBy}`);
      return res.status(403).json({ error: "Access denied." });
    }
    
    await doc.deleteOne();

    console.log(`[AI Files] Deleted file "${doc.fileName}" (ID: ${doc._id})`);
    res.json({ message: `File "${doc.fileName}" deleted successfully` });
  } catch (err) {
    console.error("[AI Files] Delete error:", err);
    res.status(500).json({ error: "Failed to delete file" });
  }
});

/**
 * GET /:id/export — Export file data as xlsx or csv.
 * Query params: format=xlsx|csv  (default: xlsx)
 *
 * Reconstructs the FULL original file structure with ALL columns and ALL rows.
 */
router.get("/:id/export", authenticateToken, async (req, res) => {
  try {
    const doc = await ImportedFile.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: "File not found" });

    const { role, userId, username } = req.user;
    // Ownership check: only owner or admin can export
    const isOwner = doc.uploadedByUserId
      ? doc.uploadedByUserId === userId.toString()
      : doc.uploadedBy === username;
    const isAdmin = (role === "super_admin" || role === "admin");

    if (!isOwner && !isAdmin) {
      console.warn(`[Security] User ${userId} attempted to export file ${req.params.id} owned by ${doc.uploadedByUserId || doc.uploadedBy}`);
      return res.status(403).json({ error: "Access denied." });
    }

    const format = (req.query.format || "xlsx").toLowerCase();
    const headers = doc.columnHeaders || [];
    const rawData = doc.rawData || [];

    // Rebuild rows from objects
    const rows = rawData.map(obj => headers.map(h => obj[h] !== undefined ? obj[h] : ""));

    // Build worksheet
    const wsData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    // Auto column widths
    const colWidths = headers.map((h, ci) => {
      let maxLen = h.length;
      rows.forEach(row => {
        const val = row[ci];
        if (val != null) maxLen = Math.max(maxLen, String(val).length);
      });
      return { wch: Math.min(maxLen + 4, 60) };
    });
    ws["!cols"] = colWidths;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, doc.fileName.substring(0, 31) || "Sheet1");

    // Also add per-module sheets
    if (doc.detectedModules && doc.detectedModules.length > 1) {
      for (const mod of doc.detectedModules) {
        if (!mod.columns || mod.columns.length === 0) continue;
        const modHeaders = mod.columns;
        const modRows = rawData.map(obj => modHeaders.map(h => obj[h] !== undefined ? obj[h] : ""));
        const modWs = XLSX.utils.aoa_to_sheet([modHeaders, ...modRows]);
        const modColWidths = modHeaders.map((h, ci) => {
          let maxLen = h.length;
          modRows.forEach(row => {
            const val = row[ci];
            if (val != null) maxLen = Math.max(maxLen, String(val).length);
          });
          return { wch: Math.min(maxLen + 4, 60) };
        });
        modWs["!cols"] = modColWidths;
        // Sheet name max 31 chars
        const sheetName = `${mod.icon} ${mod.name}`.substring(0, 31);
        XLSX.utils.book_append_sheet(wb, modWs, sheetName);
      }
    }

    if (format === "csv") {
      const csvOutput = XLSX.utils.sheet_to_csv(ws);
      const safeName = (doc.fileName || "export").replace(/[^a-zA-Z0-9_\-]/g, "_");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.csv"`);
      return res.send(csvOutput);
    }

    // Default: xlsx
    const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const safeName = (doc.fileName || "export").replace(/[^a-zA-Z0-9_\-]/g, "_");
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.xlsx"`);
    res.send(Buffer.from(xlsxBuffer));
  } catch (err) {
    console.error("[AI Files] Export error:", err);
    res.status(500).json({ error: "Failed to export file" });
  }
});

module.exports = router;
