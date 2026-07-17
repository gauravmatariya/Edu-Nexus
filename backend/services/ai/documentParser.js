/**
 * services/ai/documentParser.js — Multi-format document text extraction.
 *
 * Supported formats:
 *  - PDF       → pdf-parse
 *  - DOCX      → mammoth
 *  - XLSX/XLS/CSV/ODS → xlsx
 *  - TXT/RTF/DOC → raw text
 *
 * Returns { text, metadata }
 */

const pdfParse = require("pdf-parse");
const mammoth  = require("mammoth");
const XLSX     = require("xlsx");

const MAX_TEXT_LENGTH = 30000; // chars — truncate to fit within token limits

// MIME → handler mapping
const SPREADSHEET_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "application/csv",
  "application/vnd.oasis.opendocument.spreadsheet",
  "text/tab-separated-values",
]);

const PDF_MIMES = new Set([
  "application/pdf",
]);

const DOCX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const DOC_MIMES = new Set([
  "application/msword",
]);

const TEXT_MIMES = new Set([
  "text/plain",
  "text/rtf",
  "application/rtf",
]);

/**
 * Detect parser type from MIME type and file extension.
 */
function detectFormat(mimeType, fileName) {
  const ext = (fileName || "").split(".").pop().toLowerCase();

  if (SPREADSHEET_MIMES.has(mimeType) || ["xlsx", "xls", "csv", "ods", "tsv"].includes(ext)) return "spreadsheet";
  if (PDF_MIMES.has(mimeType) || ext === "pdf") return "pdf";
  if (DOCX_MIMES.has(mimeType) || ext === "docx") return "docx";
  if (DOC_MIMES.has(mimeType) || ext === "doc") return "doc";
  if (TEXT_MIMES.has(mimeType) || ["txt", "rtf"].includes(ext)) return "text";

  // Fallback: try as text
  return "text";
}

/**
 * Parse a spreadsheet and return structured text representation.
 */
function parseSpreadsheet(buffer, fileName) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const parts = [];
  let totalRows = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (jsonData.length === 0) continue;

    const headers = Object.keys(jsonData[0]);
    totalRows += jsonData.length;

    parts.push(`\n=== SHEET: ${sheetName} ===`);
    parts.push(`Columns: ${headers.join(" | ")}`);
    parts.push(`Total rows: ${jsonData.length}`);

    // Include sample rows (up to 5) for type inference
    const sampleRows = jsonData.slice(0, 5);
    parts.push("Sample data:");
    for (const row of sampleRows) {
      const vals = headers.map(h => String(row[h] || "").substring(0, 60));
      parts.push(`  ${vals.join(" | ")}`);
    }
  }

  return {
    text: parts.join("\n"),
    metadata: {
      format: "spreadsheet",
      sheets: workbook.SheetNames.length,
      totalRows,
      fileName,
    },
  };
}

/**
 * Parse a PDF file and extract text.
 */
async function parsePDF(buffer, fileName) {
  const data = await pdfParse(buffer);

  return {
    text: data.text || "",
    metadata: {
      format: "pdf",
      pages: data.numpages || 0,
      fileName,
    },
  };
}

/**
 * Parse a DOCX file and extract text.
 */
async function parseDOCX(buffer, fileName) {
  const result = await mammoth.extractRawText({ buffer });

  return {
    text: result.value || "",
    metadata: {
      format: "docx",
      fileName,
    },
  };
}

/**
 * Parse raw text files (TXT, RTF, DOC fallback).
 */
function parseText(buffer, fileName, format) {
  const text = buffer.toString("utf-8");

  return {
    text,
    metadata: {
      format: format || "text",
      fileName,
    },
  };
}

/**
 * Main entry point — parse any supported document.
 *
 * @param {Buffer} buffer   - File contents
 * @param {string} fileName - Original file name
 * @param {string} mimeType - MIME type
 * @returns {Promise<{ text: string, metadata: object }>}
 */
async function parseDocument(buffer, fileName, mimeType) {
  const format = detectFormat(mimeType, fileName);
  console.log("[AI/Parser] Parsing document: %s (format: %s, size: %d bytes)", fileName, format, buffer.length);

  let result;

  switch (format) {
    case "spreadsheet":
      result = parseSpreadsheet(buffer, fileName);
      break;
    case "pdf":
      result = await parsePDF(buffer, fileName);
      break;
    case "docx":
      result = await parseDOCX(buffer, fileName);
      break;
    case "doc":
    case "text":
    default:
      result = parseText(buffer, fileName, format);
      break;
  }

  // Validate we got content
  if (!result.text || result.text.trim().length === 0) {
    throw new Error("No text content could be extracted from this document. It may be a scanned image or an empty file.");
  }

  // Truncate if necessary
  if (result.text.length > MAX_TEXT_LENGTH) {
    console.log("[AI/Parser] Truncating text from %d to %d chars", result.text.length, MAX_TEXT_LENGTH);
    result.text = result.text.substring(0, MAX_TEXT_LENGTH) + "\n\n[... Document truncated for analysis ...]";
    result.metadata.truncated = true;
  }

  result.metadata.textLength = result.text.length;
  console.log("[AI/Parser] Extracted %d chars of text", result.text.length);

  return result;
}

module.exports = { parseDocument, detectFormat };
