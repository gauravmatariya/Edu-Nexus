/**
 * services/moduleDetector.js — AI-powered module detection engine.
 *
 * Analyzes column names using NLP-style keyword similarity
 * and pattern detection to group related columns into logical modules.
 *
 * Features:
 *  - Keyword-based semantic grouping
 *  - Fuzzy matching for different naming styles
 *  - Auto-cleaning (trim, normalize)
 *  - Smart module naming based on column meaning
 *  - Handles missing values, duplicate columns
 *  - Fallback to raw structure if detection fails
 */

// ── Module keyword definitions ─────────────────────────────────────────────
// Each entry: { name, icon, keywords (lowercase), priority }
const MODULE_DEFINITIONS = [
  {
    name: "Research Grant",
    icon: "💰",
    keywords: ["grant", "funding", "fund", "sanction", "investigator", "co-investigator", "principal investigator", "research project", "project cost", "agency type", "collaboration"],
    priority: 10,
  },
  {
    name: "Patent Details",
    icon: "📜",
    keywords: ["patent", "inventor", "filing", "application number", "patent number", "publication number", "invention"],
    priority: 10,
  },
  {
    name: "Research Publication",
    icon: "📄",
    keywords: ["journal", "issn", "isbn", "volume", "issue", "publisher", "publication", "article", "indexed", "scopus", "web of science", "ugc care", "research paper", "weblink"],
    priority: 9,
  },
  {
    name: "Conference Participation",
    icon: "🎤",
    keywords: ["conference", "paper title", "organizer", "venue", "national", "international", "symposium", "seminar"],
    priority: 8,
  },
  {
    name: "Book / Book Chapter",
    icon: "📚",
    keywords: ["book", "chapter", "book name", "book chapter", "book title"],
    priority: 8,
  },
  {
    name: "Placement Details",
    icon: "🏢",
    keywords: ["placement", "company", "salary", "batch size", "placed", "package", "offer", "recruit", "campus"],
    priority: 9,
  },
  {
    name: "Student Information",
    icon: "🎓",
    keywords: ["enrollment", "enroll", "roll no", "student name", "student id", "admission", "semester", "cgpa", "gpa", "grade", "marks", "percentage", "division"],
    priority: 7,
  },
  {
    name: "Faculty Information",
    icon: "👨‍🏫",
    keywords: ["faculty", "employee code", "employee id", "designation", "teaching", "non teaching", "staff"],
    priority: 7,
  },
  {
    name: "Personal Details",
    icon: "👤",
    keywords: ["first name", "last name", "full name", "email", "phone", "mobile", "address", "city", "state", "country", "gender", "date of birth", "dob", "age", "contact"],
    priority: 5,
  },
  {
    name: "Financial Data",
    icon: "💵",
    keywords: ["amount", "cost", "price", "fee", "payment", "budget", "expenditure", "revenue", "income", "salary offered", "stipend", "utilized"],
    priority: 6,
  },
  {
    name: "Fellowship Details",
    icon: "🎓",
    keywords: ["fellowship", "fellow", "scholarship", "qualifying exam", "gate", "net", "sponsoring"],
    priority: 8,
  },
  {
    name: "Award / Recognition",
    icon: "🏆",
    keywords: ["award", "recognition", "prize", "honor", "medal", "achievement", "awardee", "awarding"],
    priority: 8,
  },
  {
    name: "Workshop / FDP",
    icon: "🏫",
    keywords: ["workshop", "fdp", "sttp", "training", "professional development", "participants count", "convenor", "organizing committee"],
    priority: 8,
  },
  {
    name: "Collaboration / MoU",
    icon: "🤝",
    keywords: ["collaboration", "mou", "memorandum", "agreement", "partner", "institution", "industry", "beneficiary"],
    priority: 8,
  },
  {
    name: "PhD Details",
    icon: "🎓",
    keywords: ["phd", "thesis", "scholar", "guide", "co-guide", "registration", "doctoral"],
    priority: 9,
  },
  {
    name: "Course / Academic",
    icon: "📖",
    keywords: ["course", "subject", "credit", "program", "curriculum", "syllabus", "module", "class", "lecture", "academic year"],
    priority: 6,
  },
  {
    name: "Event Management",
    icon: "🏅",
    keywords: ["event", "sports", "cultural", "competition", "from date", "to date", "online", "offline"],
    priority: 6,
  },
  {
    name: "Seed Money / Project",
    icon: "🌱",
    keywords: ["seed money", "project code", "project title", "project start", "project completion", "project status", "ssip"],
    priority: 9,
  },
  {
    name: "Consultancy",
    icon: "🤝",
    keywords: ["consultancy", "sponsoring agency", "industry", "consulting"],
    priority: 8,
  },
  {
    name: "Date / Time Information",
    icon: "📅",
    keywords: ["date", "time", "year", "month", "timestamp", "created", "updated"],
    priority: 2,  // Low priority — dates often overlap with other modules
  },
  {
    name: "Identification",
    icon: "🆔",
    keywords: ["id", "serial", "sr no", "sr. no", "sl no", "s.no", "serial number", "index", "code", "reference"],
    priority: 1,  // Very low — almost always present
  },
];

// ── Normalization helpers ──────────────────────────────────────────────────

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

// ── Fuzzy keyword matching ─────────────────────────────────────────────────

/**
 * Calculate match score between a column name and a module definition.
 * Uses substring matching, word overlap, and fuzzy similarity.
 */
function calculateMatchScore(normalizedCol, moduleDefinition) {
  let score = 0;
  const colWords = normalizedCol.split(" ").filter(w => w.length > 1);

  for (const keyword of moduleDefinition.keywords) {
    // Exact substring match (highest confidence)
    if (normalizedCol.includes(keyword)) {
      score += 10 * keyword.split(" ").length; // Multi-word keywords score higher
      continue;
    }

    // Word-level overlap
    const kwWords = keyword.split(" ");
    const overlap = kwWords.filter(kw => colWords.some(cw => 
      cw === kw || 
      (cw.length > 3 && kw.length > 3 && (cw.startsWith(kw.substring(0, 4)) || kw.startsWith(cw.substring(0, 4))))
    )).length;

    if (overlap > 0) {
      score += (overlap / kwWords.length) * 5;
    }
  }

  return score;
}

// ── De-duplication ─────────────────────────────────────────────────────────

/**
 * Remove duplicate columns (same name, case-insensitive).
 * Keeps the first occurrence.
 */
// eslint-disable-next-line no-unused-vars
function deduplicateColumns(headers) {
  const seen = new Map();
  const result = [];
  const indexMap = []; // Maps result indices to original indices

  for (let i = 0; i < headers.length; i++) {
    const normalized = normalizeHeader(headers[i]);
    if (!seen.has(normalized)) {
      seen.set(normalized, i);
      result.push(headers[i]);
      indexMap.push(i);
    }
  }

  return { headers: result, indexMap };
}

// ── Main detection function ────────────────────────────────────────────────

/**
 * detectModules(headers, rows)
 *
 * @param {string[]} headers  — Column header names
 * @param {any[][]}  rows     — Array of row arrays (same length as headers)
 * @returns {{ modules: DetectedModule[], columnTypes: Object }}
 *
 * DetectedModule shape:
 *   { name, icon, columns: string[], columnIndices: number[], rowCount }
 */
function detectModules(headers, rows) {
  if (!headers || headers.length === 0) {
    return { modules: [{ name: "Raw Data", icon: "📁", columns: [], columnIndices: [], rowCount: rows.length }], columnTypes: {} };
  }

  // Step 1: Normalize headers
  const normalizedHeaders = headers.map(normalizeHeader);

  // Step 2: Score each column against each module definition
  const columnAssignments = new Map(); // columnIndex → { moduleName, score }
  const moduleColumns = new Map();     // moduleName → { def, columns: [{index, header}] }

  for (let ci = 0; ci < headers.length; ci++) {
    const nh = normalizedHeaders[ci];
    if (!nh) continue;

    let bestModule = null;
    let bestScore = 0;

    for (const moduleDef of MODULE_DEFINITIONS) {
      const score = calculateMatchScore(nh, moduleDef);
      // Weight by module priority to break ties
      const weightedScore = score + (score > 0 ? moduleDef.priority * 0.1 : 0);

      if (weightedScore > bestScore) {
        bestScore = weightedScore;
        bestModule = moduleDef;
      }
    }

    // Minimum threshold to assign
    if (bestModule && bestScore >= 3) {
      columnAssignments.set(ci, { moduleName: bestModule.name, score: bestScore });

      if (!moduleColumns.has(bestModule.name)) {
        moduleColumns.set(bestModule.name, { def: bestModule, columns: [] });
      }
      moduleColumns.get(bestModule.name).columns.push({ index: ci, header: headers[ci] });
    }
  }

  // Step 3: Unassigned columns → "General Data" module
  const unassigned = [];
  for (let ci = 0; ci < headers.length; ci++) {
    if (!columnAssignments.has(ci) && normalizedHeaders[ci]) {
      unassigned.push({ index: ci, header: headers[ci] });
    }
  }

  if (unassigned.length > 0) {
    moduleColumns.set("General Data", {
      def: { name: "General Data", icon: "📋", priority: 0 },
      columns: unassigned,
    });
  }

  // Step 4: Merge tiny modules (< 2 columns) into nearest larger module or General Data
  const smallModules = [];
  const validModules = [];

  for (const [name, data] of moduleColumns) {
    if (name !== "General Data" && data.columns.length < 2 && name !== "Identification" && name !== "Date / Time Information") {
      smallModules.push(data);
    } else {
      validModules.push(data);
    }
  }

  // Add small module columns to General Data
  if (smallModules.length > 0) {
    let generalData = validModules.find(m => m.def.name === "General Data");
    if (!generalData) {
      generalData = { def: { name: "General Data", icon: "📋", priority: 0 }, columns: [] };
      validModules.push(generalData);
    }
    for (const sm of smallModules) {
      generalData.columns.push(...sm.columns);
    }
  }

  // Step 5: Infer column types
  const columnTypes = {};
  for (let ci = 0; ci < headers.length; ci++) {
    const colValues = rows.map(row => row[ci]);
    columnTypes[headers[ci]] = inferDataType(headers[ci], colValues);
  }

  // Step 6: Build final module array
  const modules = validModules
    .filter(m => m.columns.length > 0)
    .sort((a, b) => (b.def.priority || 0) - (a.def.priority || 0))
    .map(m => ({
      name: m.def.name,
      icon: m.def.icon || "📁",
      columns: m.columns.map(c => c.header),
      columnIndices: m.columns.map(c => c.index),
      rowCount: rows.length,
    }));

  // Fallback: if no modules detected, create a single raw module
  if (modules.length === 0) {
    modules.push({
      name: "Raw Data",
      icon: "📁",
      columns: headers,
      columnIndices: headers.map((_, i) => i),
      rowCount: rows.length,
    });
  }

  return { modules, columnTypes };
}

// ── Data cleaning ──────────────────────────────────────────────────────────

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

// ── Exports ────────────────────────────────────────────────────────────────

module.exports = {
  detectModules,
  cleanData,
  normalizeHeader,
  cleanCellValue,
  inferDataType,
};
