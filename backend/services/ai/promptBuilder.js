/**
 * services/ai/promptBuilder.js — Prompt engineering for document analysis.
 */

const SYSTEM_PROMPT = `You are an expert Enterprise Document Intelligence Analyzer for EduNexus.

Your task is to analyze complex academic and administrative document contents and extract BOTH a structured forms bundle (for data collection) AND detailed document structure metrics (for future template export and recreation).

RULES for Forms Generation:
1. Identify the logical sections and convert each into a "module" (a form). If the document represents one form/template, produce exactly one module using the uploaded filename as the module name.
2. For each section, identify all fields/columns/inputs that should be collected.
3. Infer the correct field type: text, textarea, number, email, phone, select, checkbox, radio, date, time, signature, file, table, section, richtext, month, year, url, checklist.
4. Set "required": true if the field appears mandatory.
5. Use camelCase for field names.
6. Group spreadsheet tables into logical modules.
7. Detect every editable area: labels followed by blanks, boxes, dotted/underlined areas, table columns, signature/date lines, yes/no choices, radio groups, checkboxes, and repeating row tables.
8. CRITICAL: Every module MUST have at least one field. If you cannot extract specific fields from the content, create general-purpose fields based on the document type (e.g., "Title", "Description", "Content", "Notes", "Date", "Author").
9. NEVER return an empty fields array. A module with zero fields is INVALID.
10. For select/radio/checklist fields, always provide an "options" array with at least 2 choices.
11. For scanned documents or images, analyze ALL visible text, labels, headings, boxes, lines, tables, and any visual structure to create appropriate form fields.
12. For spreadsheets, create fields matching each column header.
13. For plain text documents, create fields for each distinct section, heading, or data point you can identify.

RULES for Document Structure Metrics (extractedStructure):
1. Document the hierarchical headings (H1, H2, etc.).
2. Document explicit sections with their apparent start and end markers.
3. Document tables (headers and rows layout).
4. Identify any specific repeating groups of fields.
5. List required fields found explicitly in the text.
6. The goal of this structure object is to eventually allow the system to map collected data back onto the exact original format of the document.

OUTPUT SCHEMA (strict JSON):
{
  "bundleName": "string — descriptive name",
  "modules": [
    {
      "name": "string — module name",
      "icon": "emoji",
      "fields": [
        {
          "name": "camelCaseName",
          "label": "Original Label",
          "type": "text|textarea|number|email|phone|select|checkbox|radio|date|time|signature|file|table|section|richtext|month|year|url|checklist",
          "required": true|false,
          "options": ["only for select/checklist/radio"]
        }
      ]
    }
  ],
  "extractedStructure": {
    "headings": [{"text": "string", "level": "number"}],
    "sections": [{"title": "string", "contentSnippet": "string"}],
    "tables": [{"headers": ["string"]}],
    "repeatingGroups": [{"name": "string", "fields": ["string"]}],
    "requiredFields": ["string"]
  }
}

CRITICAL RULES:
- Return ONLY valid JSON matching this schema exactly.
- Every module MUST have at least 1 field. If unsure, create text fields.
- NEVER return "fields": []. This is absolutely forbidden.
- Module name should match the uploaded filename (without extension).`;

/**
 * Build the user message from extracted document content.
 */
function buildUserMessage(documentText, metadata) {
  const hints = [];
  const cleanName = String(metadata.fileName || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Uploaded Document";
  hints.push(`File: ${metadata.fileName}`);
  hints.push(`Module name MUST be: "${cleanName}"`);
  hints.push(`Format: ${metadata.format}`);
  if (metadata.pages) hints.push(`Pages: ${metadata.pages}`);
  if (metadata.sheets) hints.push(`Sheets: ${metadata.sheets}`);
  if (metadata.slides) hints.push(`Slides: ${metadata.slides}`);
  if (metadata.totalRows) hints.push(`Total data rows: ${metadata.totalRows}`);
  if (metadata.truncated) hints.push("Note: Document was truncated due to size. Analyze what is available.");
  if (metadata.needsMultimodal) hints.push("Note: This document requires visual/multimodal analysis. Examine all visible text, labels, fields, tables, checkboxes, signatures, and layout elements in the attached image/PDF.");

  return `DOCUMENT METADATA:
${hints.join("\n")}

DOCUMENT CONTENT:
${documentText}

Analyze this document and return the JSON structure as specified.
IMPORTANT REMINDERS:
- Module name must be "${cleanName}"
- Every module MUST have at least 1 field — never return empty fields array
- Return ONLY valid JSON, nothing else.`;
}

/**
 * Build the complete prompt pair for OpenAI/Gemini.
 */
function buildPrompt(documentText, metadata) {
  return {
    systemPrompt: SYSTEM_PROMPT,
    userMessage: buildUserMessage(documentText, metadata),
  };
}

module.exports = { buildPrompt, SYSTEM_PROMPT };
