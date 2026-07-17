/**
 * services/ai/responseParser.js — Parse and validate OpenAI JSON responses.
 */

const VALID_FIELD_TYPES = new Set(["text", "number", "date", "time", "month", "url", "textarea", "select", "email", "file", "checklist", "year", "phone", "checkbox", "radio", "signature", "table", "section", "richtext"]);

const FIELD_TYPE_ALIASES = {
  short_text: "text",
  shorttext: "text",
  long_text: "textarea",
  longtext: "textarea",
  dropdown: "select",
  drop_down: "select",
  file_upload: "file",
  fileupload: "file",
  rich_text: "richtext",
  richtext: "richtext",
  string: "text",
  integer: "number",
  float: "number",
  boolean: "checkbox",
  multiline: "textarea",
  multi_select: "checklist",
  multiselect: "checklist",
  tel: "phone",
  telephone: "phone",
  datetime: "date",
  upload: "file",
};

/**
 * Strip markdown code fences from a string.
 */
function stripCodeFences(str) {
  let cleaned = str.trim();
  if (cleaned.startsWith("```")) {
    const firstNewline = cleaned.indexOf("\n");
    if (firstNewline > -1) cleaned = cleaned.substring(firstNewline + 1);
  }
  if (cleaned.endsWith("```")) {
    cleaned = cleaned.substring(0, cleaned.length - 3);
  }
  return cleaned.trim();
}

/**
 * Try to extract JSON from a potentially malformed response.
 */
function extractJSON(text) {
  // Try direct parse first
  try {
    return JSON.parse(text);
  } catch (_) {
    // continue
  }

  // Try to find JSON object boundaries
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(text.substring(firstBrace, lastBrace + 1));
    } catch (_) {
      // continue
    }
  }

  // Try fixing common issues: trailing commas, truncated arrays
  let cleaned = text.substring(firstBrace !== -1 ? firstBrace : 0, lastBrace !== -1 ? lastBrace + 1 : text.length);
  // Remove trailing commas before closing brackets/braces
  cleaned = cleaned.replace(/,\s*([\]}])/g, "$1");
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    // continue
  }

  return null;
}

/**
 * Convert a label string to a safe camelCase field name.
 */
function toCamelCase(label) {
  return label
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .map((word, i) => i === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join("")
    .substring(0, 40) || "field";
}

function deduplicateFieldNames(fields) {
  const seen = new Map();
  return fields.map(field => {
    let name = field.name;
    if (seen.has(name)) {
      const count = seen.get(name) + 1;
      seen.set(name, count);
      name = `${name}${count}`;
    } else {
      seen.set(name, 1);
    }
    return { ...field, name };
  });
}

function normalizeField(raw) {
  if (!raw || typeof raw !== "object") return null;

  const label = String(raw.label || raw.name || "").trim();
  if (!label) return null;

  let name = String(raw.name || "").trim();
  if (!name || /[^a-zA-Z0-9_]/.test(name)) name = toCamelCase(label);

  let type = String(raw.type || "text").toLowerCase().trim().replace(/\s+/g, "_");
  type = FIELD_TYPE_ALIASES[type] || type;
  if (!VALID_FIELD_TYPES.has(type)) type = "text";

  const field = {
    name,
    label,
    type,
    required: Boolean(raw.required),
  };

  if ((type === "select" || type === "checklist" || type === "radio") && Array.isArray(raw.options) && raw.options.length > 0) {
    field.options = raw.options.map(o => String(o).trim()).filter(Boolean);
  }

  return field;
}

/**
 * Generate fallback fields when AI returns a module with no fields.
 * Creates sensible default fields based on the module name.
 */
function generateFallbackFields(moduleName) {
  const name = (moduleName || "").toLowerCase();
  const fields = [
    { name: "title", label: "Title", type: "text", required: true },
    { name: "description", label: "Description", type: "textarea", required: false },
    { name: "date", label: "Date", type: "date", required: false },
    { name: "notes", label: "Additional Notes", type: "textarea", required: false },
  ];

  // Add context-specific fields
  if (/report|paper|article|publication/i.test(name)) {
    fields.splice(2, 0, { name: "author", label: "Author", type: "text", required: true });
  }
  if (/form|application|request/i.test(name)) {
    fields.splice(1, 0, { name: "applicantName", label: "Applicant Name", type: "text", required: true });
    fields.push({ name: "signature", label: "Signature", type: "signature", required: false });
  }

  return fields;
}

/**
 * Validate and normalize the full AI response.
 *
 * @param {string} responseText - Raw text from OpenAI
 * @returns {{ bundleName: string, modules: Array, extractedStructure?: object }}
 */
function parseAIResponse(responseText) {
  if (!responseText || typeof responseText !== "string") throw new Error("Empty response from AI");

  const cleaned = stripCodeFences(responseText);

  let parsed = extractJSON(cleaned);
  if (!parsed) {
    console.error("[AI/ResponseParser] JSON parse failed. Raw response (first 500 chars):", cleaned.substring(0, 500));
    throw new Error("AI returned invalid JSON. Please retry.");
  }

  if (!parsed || typeof parsed !== "object") throw new Error("AI response is not a valid object");

  const bundleName = String(parsed.bundleName || parsed.bundle_name || "AI Generated Bundle").trim();

  if (!Array.isArray(parsed.modules) || parsed.modules.length === 0) {
    // Last resort: if the response has fields at the top level, wrap it as a module
    if (Array.isArray(parsed.fields) && parsed.fields.length > 0) {
      parsed.modules = [{ name: bundleName, icon: "📋", fields: parsed.fields }];
    } else {
      throw new Error("AI could not identify any modules in this document. Try a more structured document.");
    }
  }

  const modules = [];
  for (const rawModule of parsed.modules) {
    if (!rawModule || typeof rawModule !== "object") continue;

    const name = String(rawModule.name || "").trim();
    if (!name) continue;

    const icon = String(rawModule.icon || "📋").substring(0, 4);

    let fields = [];
    if (Array.isArray(rawModule.fields)) {
      fields = rawModule.fields.map(normalizeField).filter(Boolean);
    }

    // CRITICAL FIX: If AI returned a module with zero valid fields, generate fallback fields
    // instead of silently dropping the module
    if (fields.length === 0) {
      console.warn("[AI/ResponseParser] Module '%s' had 0 valid fields — generating fallback fields", name);
      fields = generateFallbackFields(name);
    }

    fields = deduplicateFieldNames(fields);
    modules.push({ name, icon, fields });
  }

  if (modules.length === 0) {
    throw new Error("AI response contained no valid modules with fields");
  }

  console.log("[AI/ResponseParser] Parsed %d modules with %d total fields",
    modules.length,
    modules.reduce((s, m) => s + m.fields.length, 0)
  );

  return { 
    bundleName, 
    modules,
    extractedStructure: parsed.extractedStructure || null
  };
}

module.exports = { parseAIResponse, stripCodeFences, toCamelCase };
