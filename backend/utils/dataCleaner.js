/**
 * utils/dataCleaner.js
 * Extracted from the legacy moduleDetector.js to preserve data cleaning logic
 * for the AI Module Detection Engine workflow.
 */

/**
 * Normalize a column header for matching.
 */
function normalizeHeader(header) {
  if (header == null) return "";
  return String(header)
    .toLowerCase()
    .replace(/[_\-\.]+/g, " ")       // underscores, hyphens, dots → spaces
    .replace(/\s+/g, " ")            // collapse whitespace
    .replace(/[^a-z0-9 /&]/g, "")    // strip special chars except / and &
    .trim();
}

/**
 * Clean a single cell value.
 */
function cleanCellValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString().split("T")[0];
  return String(value).trim();
}

/**
 * Detect if a column is primarily numeric.
 */
function isNumericColumn(values) {
  const nonEmpty = values.filter(v => v !== "" && v !== null && v !== undefined);
  if (nonEmpty.length === 0) return false;
  const numCount = nonEmpty.filter(v => !isNaN(Number(v))).length;
  return numCount / nonEmpty.length > 0.7;
}

/**
 * Detect if a column is primarily date-like.
 */
function isDateColumn(values) {
  const nonEmpty = values.filter(v => v !== "" && v !== null && v !== undefined);
  if (nonEmpty.length === 0) return false;
  const datePatterns = [
    /^\d{4}-\d{2}-\d{2}/,           // ISO date
    /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/, // MM/DD/YYYY or DD-MM-YYYY
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i, // Month names
  ];
  const dateCount = nonEmpty.filter(v => {
    const s = String(v);
    return datePatterns.some(p => p.test(s)) || !isNaN(Date.parse(s));
  }).length;
  return dateCount / nonEmpty.length > 0.5;
}

/**
 * Infer data type for a column from its values.
 */
function inferDataType(header, values) {
  if (isDateColumn(values)) return "date";
  if (isNumericColumn(values)) return "number";
  
  const normalizedHeader = normalizeHeader(header);
  if (/email/.test(normalizedHeader)) return "email";
  if (/url|link|weblink|website/.test(normalizedHeader)) return "url";
  if (/phone|mobile|tel/.test(normalizedHeader)) return "phone";
  
  return "text";
}

/**
 * Clean the entire dataset:
 *  - Trim whitespace from string cells
 *  - Normalize empty-ish values to ""
 *  - Remove fully empty rows
 */
function cleanData(headers, rows) {
  const cleanedRows = [];

  for (const row of rows) {
    const cleanedRow = [];
    let hasData = false;

    for (let ci = 0; ci < headers.length; ci++) {
      const val = cleanCellValue(row[ci]);
      cleanedRow.push(val);
      if (val !== "" && val !== 0 && val !== false) hasData = true;
    }

    if (hasData) {
      cleanedRows.push(cleanedRow);
    }
  }

  // Clean headers too
  const cleanedHeaders = headers.map(h => {
    if (h == null) return "Column";
    return String(h).trim() || "Column";
  });

  // Handle duplicate headers by appending suffix
  const headerCounts = {};
  const deduped = cleanedHeaders.map(h => {
    if (headerCounts[h] !== undefined) {
      headerCounts[h]++;
      return `${h} (${headerCounts[h]})`;
    }
    headerCounts[h] = 0;
    return h;
  });

  return { headers: deduped, rows: cleanedRows };
}

module.exports = {
  cleanData,
  normalizeHeader,
  cleanCellValue,
  inferDataType,
};
