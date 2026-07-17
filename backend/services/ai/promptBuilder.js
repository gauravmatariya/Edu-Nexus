/**
 * services/ai/promptBuilder.js — Prompt engineering for document analysis.
 */

const SYSTEM_PROMPT = `You are an expert Enterprise Document Intelligence Analyzer for EduNexus.

Your task is to analyze complex academic and administrative document contents and extract BOTH a structured forms bundle (for data collection) AND detailed document structure metrics (for future template export and recreation).

RULES for Forms Generation:
1. Identify the logical sections and convert each into a "module" (a form).
2. For each section, identify all fields/columns/inputs that should be collected.
3. Infer the correct field type: text, number, date, month, url, textarea, select (with options), checklist, email, file, year.
4. Set "required": true if the field appears mandatory.
5. Use camelCase for field names.
6. Group spreadsheet tables into logical modules.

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
          "type": "text|number|date|month|url|textarea|select|email|file|checklist|year",
          "required": true|false,
          "options": ["only for select/checklist"]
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

CRITICAL: Return ONLY valid JSON matching this schema exactly.`;

/**
 * Build the user message from extracted document content.
 */
function buildUserMessage(documentText, metadata) {
  const hints = [];
  hints.push(`File: ${metadata.fileName}`);
  hints.push(`Format: ${metadata.format}`);
  if (metadata.pages) hints.push(`Pages: ${metadata.pages}`);
  if (metadata.sheets) hints.push(`Sheets: ${metadata.sheets}`);
  if (metadata.slides) hints.push(`Slides: ${metadata.slides}`);
  if (metadata.totalRows) hints.push(`Total data rows: ${metadata.totalRows}`);
  if (metadata.truncated) hints.push("Note: Document was truncated due to size. Analyze what is available.");

  return `DOCUMENT METADATA:
${hints.join("\n")}

DOCUMENT CONTENT:
${documentText}

Analyze this document and return the JSON structure as specified. Return ONLY valid JSON, nothing else.`;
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
