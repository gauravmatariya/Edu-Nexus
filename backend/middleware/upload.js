/**
 * middleware/upload.js — Multer configuration for file uploads.
 *
 * All uploaded files are held in memory (no temp disk I/O) and then
 * either saved locally or push to Google Drive in the route handler.
 *
 * Accepted types: PDF, JPEG, PNG, Word (.doc/.docx), Excel (.xls/.xlsx)
 * Max file size: 50 MB
 */

const multer = require("multer");

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "application/csv",
  "application/json",
  "text/tab-separated-values",
  "application/octet-stream",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type: ${file.mimetype}`));
    }
  },
});

module.exports = upload;
