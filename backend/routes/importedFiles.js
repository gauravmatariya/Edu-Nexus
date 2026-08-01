/**
 * routes/importedFiles.js — REST API for the AI-Powered Excel Manager.
 *
 * Endpoints:
 *  POST   /api/imported-files/upload       — Upload + AI analysis
 *  GET    /api/imported-files              — List all stored files (paginated)
 *  GET    /api/imported-files/:id          — Get single file with full data
 *  PUT    /api/imported-files/:id/row/:rowIndex — Update a single row
 *  POST   /api/imported-files/:id/row     — Add a new row
 *  PUT    /api/imported-files/:id/schema   — Update column definitions
 *  DELETE /api/imported-files/:id          — Delete a file
 *  GET    /api/imported-files/:id/export   — Export as xlsx or csv
 */

const express = require("express");
const router  = express.Router();
const multer  = require("multer");
const XLSX    = require("xlsx");
const path    = require("path");

const ImportedFile = require("../models/ImportedFile");
const SourceDocument = require("../models/SourceDocument");
const { authenticateToken, authenticateDownload } = require("../middleware/auth");
const { cleanData, inferDataType } = require("../utils/dataCleaner");
const axios = require("axios");
const logger = require("../utils/logger");

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";

// ── Multer for file uploads (memory storage) ───────────────────────────────

const ALLOWED_EXTENSIONS = new Set([".xlsx", ".xls", ".csv", ".json", ".tsv"]);
const ALLOWED_MIME_TYPES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // xlsx
  "application/vnd.ms-excel",                                         // xls
  "text/csv",                                                          // csv
  "application/csv",                                                   // csv alt
  "text/plain",                                                        // csv/tsv sometimes reported as text/plain
  "application/json",                                                  // json
  "text/json",                                                         // json alt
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
      cb(new Error(`Unsupported file type: ${ext}. Accepted: .xlsx, .xls, .csv, .json, .tsv`));
    }
  },
});

// ── Helper: resolve uploader identity from req.user ────────────────────────
// Supports both old JWTs (no username) and new JWTs (with username).

function getUploadedBy(req) {
  return req.user.username || req.user.userId || req.user._id || "unknown";
}

function getUploadedByUserId(req) {
  return (req.user.userId || req.user._id || "").toString();
}

// ── Helper: parse uploaded file buffer into { headers, rows } ──────────────

function parseFileBuffer(buffer, originalName) {
  if (!buffer || buffer.length === 0) {
    throw new Error("Uploaded file is empty (0 bytes).");
  }

  const ext = path.extname(originalName).toLowerCase();

  if (ext === ".json") {
    let text;
    try {
      text = buffer.toString("utf8");
    } catch (e) {
      throw new Error("Failed to read JSON file as text.");
    }

    if (!text.trim()) throw new Error("JSON file is empty.");

    let jsonData;
    try {
      jsonData = JSON.parse(text);
    } catch (e) {
      throw new Error(`Invalid JSON format: ${e.message}`);
    }

    if (!Array.isArray(jsonData)) {
      throw new Error("JSON file must contain an array of objects (e.g., [{...}, {...}]).");
    }
    if (jsonData.length === 0) {
      throw new Error("JSON array is empty — no records to import.");
    }
    if (typeof jsonData[0] !== "object" || jsonData[0] === null) {
      throw new Error("JSON array items must be objects, not primitives.");
    }

    const headers = Object.keys(jsonData[0]);
    if (headers.length === 0) {
      throw new Error("JSON objects have no keys — cannot detect column headers.");
    }
    const rows = jsonData.map(obj => headers.map(h => obj[h]));
    return { headers, rows };
  }

  if (ext === ".csv" || ext === ".tsv") {
    let workbook;
    try {
      workbook = XLSX.read(buffer, { type: "buffer", raw: false });
    } catch (e) {
      throw new Error(`Failed to parse ${ext.toUpperCase()} file: ${e.message}`);
    }

    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error(`${ext.toUpperCase()} file has no sheets.`);
    }
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });

    if (!data || data.length < 1) throw new Error(`${ext.toUpperCase()} file is empty.`);
    if (data.length < 2) throw new Error(`${ext.toUpperCase()} file has headers but no data rows.`);

    const headers = data[0].map(h => String(h || "").trim());
    const rows = data.slice(1);
    return { headers, rows };
  }

  // Excel files (.xlsx, .xls)
  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
  } catch (e) {
    throw new Error(`Failed to parse Excel file: ${e.message}. File may be corrupted or password-protected.`);
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error("Excel file has no sheets.");
  }

  const sheetName = workbook.SheetNames[0]; // Use first sheet
  const sheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });

  if (!data || data.length < 1) throw new Error("Excel file is empty.");

  // Find the header row (first non-empty row with ≥ 2 cells)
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

  if (rows.length === 0) {
    throw new Error("Excel file has column headers but no data rows.");
  }

  return { headers, rows };
}

// ── Helper: get file extension without dot ─────────────────────────────────

function getFileType(originalName) {
  return path.extname(originalName).toLowerCase().replace(".", "") || "unknown";
}

// ── Helper: check ownership ──────────────────────────────────────────────────────

function checkOwnership(doc, req) {
  const { role, userId, username, _id, instituteName } = req.user;
  const isAdmin = (role === "super_admin" || role === "admin");

  // Check by userId first (most reliable), then by username (legacy)
  const currentUserId = (userId || _id || "").toString();
  const docUserId = (doc.uploadedByUserId || "").toString();

  const isOwner = (docUserId && docUserId === currentUserId) ||
                  (username && doc.uploadedBy === username);

  // institute_admin can access any file uploaded within their institute
  const isInstituteAdmin = role === "institute_admin" &&
    instituteName && doc.instituteName === instituteName;

  return { isOwner, isAdmin: isAdmin || isInstituteAdmin };
}

// ═══════════════════════════════════════════════════════════════════════════
// ROUTES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * POST /upload — Upload a file, AI-analyze it, and store.
 */
router.post("/upload", authenticateToken, (req, res, next) => {
  fileUpload.single("file")(req, res, (multerErr) => {
    if (multerErr) {
      if (multerErr.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "File too large. Maximum allowed size is 50MB." });
      }
      return res.status(400).json({ error: multerErr.message || "File upload error." });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded. Please select a file to import." });
    }

    const fileName = req.file.originalname;
    const fileExt = path.extname(fileName).toLowerCase();
    const allowedExts = [".xlsx", ".xls", ".csv", ".json", ".tsv"];
    if (!allowedExts.includes(fileExt)) {
      return res.status(400).json({
        error: `Unsupported file type: "${fileExt}". Accepted formats: .xlsx, .csv, .json, .tsv`
      });
    }

    logger.info(`AI Import: processing file ${fileName}`, { fileName, fileSizeKB: (req.file.size / 1024).toFixed(1), uploadedBy: getUploadedBy(req) });

    // 1. Parse the file
    let parsed;
    try {
      parsed = parseFileBuffer(req.file.buffer, fileName);
    } catch (parseErr) {
      logger.error("AI Import: parse error", { error: parseErr.message });
      return res.status(400).json({ error: `Failed to parse file: ${parseErr.message}` });
    }

    // 2. Clean the data
    let cleanedHeaders, cleanedRows;
    try {
      const cleaned = cleanData(parsed.headers, parsed.rows);
      cleanedHeaders = cleaned.headers;
      cleanedRows = cleaned.rows;
    } catch (cleanErr) {
      logger.error("AI Import: data clean error", { error: cleanErr.message });
      return res.status(400).json({ error: `Failed to process file data: ${cleanErr.message}` });
    }

    if (!cleanedHeaders || cleanedHeaders.length === 0) {
      return res.status(400).json({ error: "No columns detected in file. Please ensure the file has a header row." });
    }

    if (!cleanedRows || cleanedRows.length === 0) {
      return res.status(400).json({ error: "No data rows found in file. Please ensure the file has at least one data row." });
    }

    logger.info(`AI Import: file parsed`, { rows: cleanedRows.length, columns: cleanedHeaders.length });

    // 3. AI module detection
    let modules, columnTypes;
    try {
      const response = await axios.post(`${PYTHON_AI_URL}/module/detect`, {
        headers: cleanedHeaders,
        rows: cleanedRows.slice(0, 5)
      }, {
        headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" }
      });
      
      const aiModules = response.data.modules;
      modules = [];
      columnTypes = {};
      
      for (const mod of aiModules) {
         let moduleCols = [];
         for (const form of (mod.forms || [])) {
             for (const sec of (form.sections || [])) {
                 for (const grp of (sec.groups || [])) {
                     for (const field of (grp.fields || [])) {
                         moduleCols.push(field.name);
                     }
                 }
             }
         }
         
         let matchedColumns = [];
         let columnIndices = [];
         for (const col of moduleCols) {
             const idx = cleanedHeaders.findIndex(h => h.toLowerCase().includes(col.toLowerCase()) || col.toLowerCase().includes(h.toLowerCase()));
             if (idx !== -1 && !columnIndices.includes(idx)) {
                 matchedColumns.push(cleanedHeaders[idx]);
                 columnIndices.push(idx);
             }
         }
         
         if (matchedColumns.length === 0) {
             matchedColumns = cleanedHeaders;
             columnIndices = cleanedHeaders.map((_, i) => i);
         }
         
         modules.push({
             name: mod.name,
             icon: mod.icon || "📁",
             columns: matchedColumns,
             columnIndices: columnIndices,
             rowCount: cleanedRows.length
         });
      }
      
      if (modules.length === 0) {
          modules = [{ name: "Raw Data", icon: "📁", columns: cleanedHeaders, columnIndices: cleanedHeaders.map((_, i) => i), rowCount: cleanedRows.length }];
      }

      for (let ci = 0; ci < cleanedHeaders.length; ci++) {
        const colValues = cleanedRows.map(row => row[ci]);
        columnTypes[cleanedHeaders[ci]] = inferDataType(cleanedHeaders[ci], colValues);
      }
    } catch (detectErr) {
      logger.error("AI Import: module detection error", { error: detectErr.message });
      // Non-fatal: fallback to raw module
      modules = [{ name: "Raw Data", icon: "📁", columns: cleanedHeaders, columnIndices: cleanedHeaders.map((_, i) => i), rowCount: cleanedRows.length }];
      columnTypes = {};
    }

    logger.info("AI Import: modules detected", { count: modules.length, modules: modules.map(m => m.name) });

    // 4. Build raw data as array of objects
    const rawData = cleanedRows.map(row => {
      const obj = {};
      for (let ci = 0; ci < cleanedHeaders.length; ci++) {
        obj[cleanedHeaders[ci]] = row[ci] !== undefined ? row[ci] : "";
      }
      return obj;
    });

    // 5. Store in database
    const uploadedBy = getUploadedBy(req);
    const uploadedByUserId = getUploadedByUserId(req);
    const documentId = "DOC-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 6).toUpperCase();

    const doc = new SourceDocument({
      documentId:       documentId,
      fileName:         path.parse(fileName).name,
      originalName:     fileName,
      fileType:         getFileType(fileName),
      uploadedBy:       uploadedBy,
      uploadedByUserId: uploadedByUserId,
      totalRecords:     cleanedRows.length,
      totalColumns:     cleanedHeaders.length,
      detectedModules:  modules,
      columnHeaders:    cleanedHeaders,
      rawData:          rawData,
      fileSize:         req.file.size,
      // Save instituteName so institute_admin can list all files for their institute
      instituteName:    req.user.instituteName || "",
    });

    await doc.save();
    logger.info("AI Import: file saved", { fileId: doc._id, fileName: doc.fileName, records: rawData.length });

    // 6. Return response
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
        preview:         rawData.slice(0, 10),
      },
    });
  } catch (err) {
    logger.error("AI Import: unexpected error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: `File processing failed: ${err.message || "Unknown error"}` });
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

    const { role, userId, username, _id } = req.user;
    const currentUserId = (userId || _id || "").toString();
    logger.info("Data Isolation: GET /imported-files", { userId: currentUserId, username: username || "unknown", role });

    // Scope queries by role:
    //   super_admin / admin         → all files
    //   institute_admin             → all files from their institute
    //   everyone else (faculty etc) → only their own files
    let query;
    if (role === "super_admin" || role === "admin") {
      query = {};
    } else if (role === "institute_admin") {
      // All files uploaded by anyone in this institute
      query = { instituteName: req.user.instituteName || "" };
    } else {
      // Match by userId OR by username (for backward compatibility)
      query = {
        $or: [
          { uploadedByUserId: currentUserId },
          ...(username ? [{ uploadedBy: username }] : [])
        ]
      };
    }

    const [files, total] = await Promise.all([
      SourceDocument.find(query, { rawData: 0, fileData: 0, aiAnalysisResult: 0 })
        .sort({ uploadedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      SourceDocument.countDocuments(query),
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
    logger.error("AI Files: list error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to fetch files. Please try again." });
  }
});

/**
 * GET /:id — Get a single file with FULL data (including rawData).
 * Supports pagination of rawData via ?dataPage=1&dataLimit=50
 */
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    // Paginate rawData at the database level using $slice
    const dataPage  = Math.max(1, parseInt(req.query.dataPage) || 1);
    const dataLimit = Math.min(500, Math.max(1, parseInt(req.query.dataLimit) || 50));
    const dataStart = (dataPage - 1) * dataLimit;

    // First: fetch metadata + total record count (without loading rawData)
    const metaDoc = await SourceDocument.findById(req.params.id, { rawData: 0 }).lean();
    if (!metaDoc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(metaDoc, req);

    if (!isOwner && !isAdmin) {
      logger.warn("Security: unauthorized file access attempt", { userId: req.user.userId, fileId: req.params.id });
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    // Second: fetch only the paginated slice of rawData from MongoDB
    const sliceDoc = await SourceDocument.findById(req.params.id, {
      rawData: { $slice: [dataStart, dataLimit] },
      _id: 0,
    }).lean();

    const totalDataRecords = metaDoc.totalRecords || 0;

    res.json({
      ...metaDoc,
      rawData: sliceDoc?.rawData || [],
      dataPagination: {
        page: dataPage,
        limit: dataLimit,
        total: totalDataRecords,
        totalPages: Math.ceil(totalDataRecords / dataLimit),
      },
    });
  } catch (err) {
    logger.error("AI Files: get error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to fetch file data. Please try again." });
  }
});

/**
 * PUT /:id/row/:rowIndex — Update a single row in an imported file.
 */
router.put("/:id/row/:rowIndex", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    const rowIndex = parseInt(req.params.rowIndex);
    if (isNaN(rowIndex) || rowIndex < 0 || rowIndex >= (doc.rawData ? doc.rawData.length : 0)) {
      return res.status(400).json({ error: `Invalid row index: ${req.params.rowIndex}. Valid range: 0-${(doc.rawData || []).length - 1}` });
    }

    if (!req.body.row || typeof req.body.row !== "object") {
      return res.status(400).json({ error: "Request body must include a 'row' object." });
    }

    if (!doc.rawData) doc.rawData = [];
    doc.rawData[rowIndex] = req.body.row;
    doc.markModified("rawData");
    await doc.save();

    res.json({ message: "Record updated successfully.", rowIndex });
  } catch (err) {
    logger.error("AI Files: update row error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to update record. Please try again." });
  }
});

/**
 * POST /:id/row — Add a new row to an imported file.
 */
router.post("/:id/row", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    if (!req.body.row || typeof req.body.row !== "object") {
      return res.status(400).json({ error: "Request body must include a 'row' object." });
    }

    if (!doc.rawData) doc.rawData = [];

    // Build a clean row object with all current column headers
    const newRow = {};
    const headers = doc.columnHeaders || [];
    for (const h of headers) {
      newRow[h] = req.body.row[h] !== undefined ? req.body.row[h] : "";
    }

    doc.rawData.push(newRow);
    doc.totalRecords = doc.rawData.length;
    doc.markModified("rawData");
    await doc.save();

    res.json({
      message: "Record added successfully.",
      newRowIndex: doc.rawData.length - 1,
      totalRecords: doc.totalRecords,
    });
  } catch (err) {
    logger.error("AI Files: add row error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to add record. Please try again." });
  }
});

/**
 * DELETE /:id/row/:rowIndex — Delete a single row from an imported file.
 */
router.delete("/:id/row/:rowIndex", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    const rowIndex = parseInt(req.params.rowIndex);
    if (isNaN(rowIndex) || rowIndex < 0 || rowIndex >= (doc.rawData || []).length) {
      return res.status(400).json({ error: `Invalid row index: ${req.params.rowIndex}.` });
    }

    doc.rawData.splice(rowIndex, 1);
    doc.totalRecords = doc.rawData.length;
    doc.markModified("rawData");
    await doc.save();

    res.json({ message: "Record deleted successfully.", totalRecords: doc.totalRecords });
  } catch (err) {
    logger.error("AI Files: delete row error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to delete record. Please try again." });
  }
});

/**
 * PUT /:id/schema — Update column definitions (add, delete, rename).
 */
router.put("/:id/schema", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    const { actions } = req.body;
    if (!actions || !Array.isArray(actions) || actions.length === 0) {
      return res.status(400).json({ error: "Request must include a non-empty 'actions' array." });
    }

    let headers = [...(doc.columnHeaders || [])];
    let rawData = [...(doc.rawData || [])];

    for (const action of actions) {
      if (action.type === "add" && action.header) {
        if (!headers.includes(action.header)) {
          headers.push(action.header);
          rawData.forEach(row => { row[action.header] = ""; });
        }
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
    doc.totalColumns = headers.length;
    doc.rawData = rawData;
    doc.markModified("columnHeaders");
    doc.markModified("rawData");
    await doc.save();

    res.json({ message: "Schema updated successfully.", columnHeaders: headers });
  } catch (err) {
    logger.error("AI Files: schema update error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to update schema. Please try again." });
  }
});

/**
 * DELETE /:id — Delete a stored file.
 */
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      logger.warn("Security: unauthorized file delete attempt", { userId: req.user.userId, fileId: req.params.id });
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    await doc.deleteOne();
    logger.info("AI Files: file deleted", { fileId: doc._id, fileName: doc.fileName });
    res.json({ message: `File "${doc.fileName}" deleted successfully.` });
  } catch (err) {
    logger.error("AI Files: delete error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to delete file. Please try again." });
  }
});

/**
 * GET /:id/export — Export file data as xlsx or csv.
 * Query params: format=xlsx|csv  (default: xlsx)
 *
 * Supports both:
 *  - Authorization: Bearer <token>   (axios calls)
 *  - ?token=<token>                  (window.open downloads)
 */
function exportAuthMiddleware(req, res, next) {
  // If Bearer header present, use standard authenticateToken
  const authHeader = req.headers["authorization"];
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authenticateToken(req, res, next);
  }
  // Otherwise fall back to query param token (window.open)
  return authenticateDownload(req, res, next);
}

router.get("/:id/export", exportAuthMiddleware, async (req, res) => {
  try {
    const doc = await SourceDocument.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: "File not found." });

    const { isOwner, isAdmin } = checkOwnership(doc, req);
    if (!isOwner && !isAdmin) {
      logger.warn("Security: unauthorized file export attempt", { userId: req.user.userId, fileId: req.params.id });
      return res.status(403).json({ error: "Access denied. You do not own this file." });
    }

    const format = (req.query.format || "xlsx").toLowerCase();
    const headers = doc.columnHeaders || [];
    const rawData = doc.rawData || [];

    if (rawData.length === 0) {
      return res.status(400).json({ error: "File has no data to export." });
    }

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
    const safeSheetName = (doc.fileName || "Sheet1").substring(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName);

    // Also add per-module sheets (if multiple modules detected)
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
        const sheetName = `${mod.icon || ""} ${mod.name}`.substring(0, 31).trim();
        try {
          XLSX.utils.book_append_sheet(wb, modWs, sheetName);
        } catch (e) {
          // Skip sheets with duplicate names
        }
      }
    }

    const safeName = (doc.fileName || "export").replace(/[^a-zA-Z0-9_\-]/g, "_");

    if (format === "csv") {
      const csvOutput = XLSX.utils.sheet_to_csv(ws);
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.csv"`);
      return res.send(csvOutput);
    }

    // Default: xlsx
    const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.xlsx"`);
    res.send(Buffer.from(xlsxBuffer));
  } catch (err) {
    logger.error("AI Files: export error", { error: err.message, stack: err.stack });
    res.status(500).json({ error: "Failed to export file. Please try again." });
  }
});

module.exports = router;
