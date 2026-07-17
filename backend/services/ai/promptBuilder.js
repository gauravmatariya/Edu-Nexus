/**
 * services/ai/promptBuilder.js — Prompt engineering for document analysis.
 *
 * Builds system and user prompts that instruct OpenAI to:
 *  - Analyze document structure
 *  - Return a strictly-typed JSON bundle definition
 *  - Follow EduNexus module schema exactly
 */

const SYSTEM_PROMPT = `You are an expert document structure analyzer for EduNexus, an academic data management platform.

Your task is to analyze document content and extract its structure into a JSON format that can be used to create data collection forms.

RULES:
1. Return ONLY valid JSON. No markdown, no explanations, no code fences.
2. Identify the document's logical sections and convert each into a "module" (a form).
3. For each section, identify all fields/columns/inputs that should be collected.
4. Infer the correct field type from context:
   - "text" — short text (names, titles, codes)
   - "number" — numeric values (amounts, counts, quantities, years as standalone)
   - "date" — full dates (DD/MM/YYYY, YYYY-MM-DD, etc.)
   - "month" — month+year fields (e.g. "Month & Year")
   - "url" — web links, URLs
   - "textarea" — long text (descriptions, details, remarks, summaries)
   - "select" — fields with a known finite set of options (provide the options array)
5. Mark fields as "required": true if they appear mandatory or essential.
6. For select fields, provide the "options" array with the detected choices.
7. Use camelCase for field "name" values (no spaces, no special chars).
8. Use the original document labels for field "label" values.
9. Choose an appropriate emoji icon for each module based on its content.
10. If the document is a spreadsheet, each sheet/table should be a separate module.
11. Preserve the document hierarchy as accurately as possible.
12. Generate a meaningful bundle name from the document title or filename.

OUTPUT SCHEMA (strict):
{
  "bundleName": "string — descriptive name for the bundle",
  "modules": [
    {
      "name": "string — module/section name",
      "icon": "emoji — single emoji icon",
      "fields": [
        {
          "name": "camelCase — field identifier",
          "label": "string — human-readable label",
          "type": "text|number|date|month|url|textarea|select",
          "required": true|false,
          "options": ["only for select type"]
        }
      ]
    }
  ]
}`;

/**
 * Build the user message from extracted document content.
 *
 * @param {string} documentText - Extracted text content
 * @param {object} metadata     - { fileName, format, pages?, sheets?, totalRows? }
 * @returns {string}
 */
function buildUserMessage(documentText, metadata) {
  const hints = [];
  hints.push(`File: ${metadata.fileName}`);
  hints.push(`Format: ${metadata.format}`);
  if (metadata.pages) hints.push(`Pages: ${metadata.pages}`);
  if (metadata.sheets) hints.push(`Sheets: ${metadata.sheets}`);
  if (metadata.totalRows) hints.push(`Total data rows: ${metadata.totalRows}`);
  if (metadata.truncated) hints.push("Note: Document was truncated due to size. Analyze what is available.");

  return `DOCUMENT METADATA:
${hints.join("\n")}

DOCUMENT CONTENT:
${documentText}

Analyze this document and return the JSON structure as specified. Remember: return ONLY valid JSON, nothing else.`;
}

/**
 * Build the complete prompt pair for OpenAI.
 *
 * @param {string} documentText - Extracted text
 * @param {object} metadata     - Document metadata
 * @returns {{ systemPrompt: string, userMessage: string }}
 */
function buildPrompt(documentText, metadata) {
  return {
    systemPrompt: SYSTEM_PROMPT,
    userMessage: buildUserMessage(documentText, metadata),
  };
}

module.exports = { buildPrompt, SYSTEM_PROMPT };
