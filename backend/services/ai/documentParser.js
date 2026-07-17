/**
 * services/ai/documentParser.js — Multi-format document text extraction.
 *
 * Supported formats:
 *  - PDF       → pdf-parse
 *  - DOCX      → mammoth
 *  - XLSX/XLS/CSV/ODS → xlsx
 *  - PPTX      → adm-zip + xml2js
 *  - Images    → Placeholder (OCR deferred)
 *  - TXT/RTF/DOC → raw text
 *
 * Returns { text, metadata, rawBuffer, mimeType }
 */

const pdfParse = require("pdf-parse");
const mammoth  = require("mammoth");
const XLSX     = require("xlsx");
const AdmZip   = require("adm-zip");
const xml2js   = require("xml2js");

const MAX_TEXT_LENGTH = 50000; // Increased to 50k chars for Enterprise features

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

const PPTX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

const DOC_MIMES = new Set([
  "application/msword",
]);

const TEXT_MIMES = new Set([
  "text/plain",
  "text/rtf",
  "application/rtf",
]);

const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/jpg",
]);

/**
 * Detect parser type from MIME type and file extension.
 */
function detectFormat(mimeType, fileName) {
  const ext = (fileName || "").split(".").pop().toLowerCase();

  if (SPREADSHEET_MIMES.has(mimeType) || ["xlsx", "xls", "csv", "ods", "tsv"].includes(ext)) return "spreadsheet";
  if (PDF_MIMES.has(mimeType) || ext === "pdf") return "pdf";
  if (DOCX_MIMES.has(mimeType) || ext === "docx") return "docx";
  if (PPTX_MIMES.has(mimeType) || ext === "pptx") return "pptx";
  if (DOC_MIMES.has(mimeType) || ext === "doc") return "doc";
  if (TEXT_MIMES.has(mimeType) || ["txt", "rtf"].includes(ext)) return "text";
  if (IMAGE_MIMES.has(mimeType) || ["png", "jpg", "jpeg"].includes(ext)) return "image";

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

    // Include sample rows (up to 15 for enterprise parsing)
    const sampleRows = jsonData.slice(0, 15);
    parts.push("Sample data:");
    for (const row of sampleRows) {
      const vals = headers.map(h => String(row[h] || "").substring(0, 100));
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
 * Parse a DOCX file and extract text + some formatting hints if possible.
 */
async function parseDOCX(buffer, fileName) {
  // Extract raw text for now; we could use mammoth.convertToHtml for better structure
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
 * Parse PPTX file using adm-zip and xml2js.
 */
async function parsePPTX(buffer, fileName) {
  const zip = new AdmZip(buffer);
  const zipEntries = zip.getEntries();
  const slideEntries = zipEntries.filter(e => e.entryName.startsWith("ppt/slides/slide") && e.entryName.endsWith(".xml"));
  
  // Sort slides numerically
  slideEntries.sort((a, b) => {
    const aNum = parseInt(a.entryName.match(/\d+/)[0]);
    const bNum = parseInt(b.entryName.match(/\d+/)[0]);
    return aNum - bNum;
  });

  const parser = new xml2js.Parser();
  const parts = [];

  for (let i = 0; i < slideEntries.length; i++) {
    const entry = slideEntries[i];
    const xml = entry.getData().toString("utf8");
    try {
      const result = await parser.parseStringPromise(xml);
      let slideText = [];
      
      // Extract text from a:t nodes
      const extractText = (obj) => {
        if (!obj) return;
        if (typeof obj === "string") {
          slideText.push(obj);
          return;
        }
        if (Array.isArray(obj)) {
          obj.forEach(extractText);
          return;
        }
        if (typeof obj === "object") {
          for (const key of Object.keys(obj)) {
            if (key === "a:t") {
              if (Array.isArray(obj[key])) {
                slideText.push(...obj[key].map(t => typeof t === "string" ? t : t._ || ""));
              } else {
                slideText.push(typeof obj[key] === "string" ? obj[key] : obj[key]._ || "");
              }
            } else {
              extractText(obj[key]);
            }
          }
        }
      };
      
      extractText(result);
      if (slideText.length > 0) {
        parts.push(`\n=== Slide ${i + 1} ===\n${slideText.join(" ")}`);
      }
    } catch (e) {
      console.warn(`[AI/Parser] Failed to parse slide ${i + 1}`);
    }
  }

  return {
    text: parts.join("\n"),
    metadata: {
      format: "pptx",
      slides: slideEntries.length,
      fileName,
    },
  };
}

/**
 * Handle image files (OCR is deferred in Phase 1).
 */
function parseImage(buffer, fileName, format) {
  return {
    text: `[DOCUMENT_TYPE: IMAGE, FILE_NAME: ${fileName}]\nThis is an image document. OCR processing has been deferred. Please analyze the context and suggest basic structure if applicable, or instruct the user that image text extraction is currently operating in low-fidelity mode.`,
    metadata: {
      format: "image",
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
 * @returns {Promise<{ text: string, metadata: object, rawBuffer: Buffer, mimeType: string }>}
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
    case "pptx":
      result = await parsePPTX(buffer, fileName);
      break;
    case "image":
      result = parseImage(buffer, fileName, format);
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

  // Return rawBuffer and mimeType for Phase 3 (Template Storage)
  result.rawBuffer = buffer;
  result.mimeType = mimeType;

  return result;
}

module.exports = { parseDocument, detectFormat };
