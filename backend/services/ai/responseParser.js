/**
 * services/ai/responseParser.js — Parse and validate OpenAI JSON responses.
 *
 * Handles:
 *  - Stripping markdown code fences if present
 *  - JSON parsing with error recovery
 *  - Schema validation
 *  - Field type normalization
 *  - Field name sanitization and deduplication
 */

const VALID_FIELD_TYPES = new Set(["text", "number", "date", "month", "url", "textarea", "select"]);

/**
 * Strip markdown code fences from a string.
 * Handles ```json ... ``` and ``` ... ```
 */
function stripCodeFences(str) {
  let cleaned = str.trim();

  // Remove leading ```json or ```
  if (cleaned.startsWith("```")) {
    const firstNewline = cleaned.indexOf("\n");
    if (firstNewline > -1) {
      cleaned = cleaned.substring(firstNewline + 1);
    }
  }

  // Remove trailing ```
  if (cleaned.endsWith("```")) {
    cleaned = cleaned.substring(0, cleaned.length - 3);
  }

  return cleaned.trim();
}

/**
 * Convert a label string to a safe camelCase field name.
 */
function toCamelCase(label) {
  return label
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .map((word, i) =>
      i === 0
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    )
    .join("")
    .substring(0, 40) || "field";
}

/**
 * Deduplicate field names within a module by appending a counter.
 */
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

/**
 * Validate and normalize a single field object.
 */
function normalizeField(raw) {
  if (!raw || typeof raw !== "object") return null;

  const label = String(raw.label || raw.name || "").trim();
  if (!label) return null;

  let name = String(raw.name || "").trim();
  // Ensure name is valid camelCase
  if (!name || /[^a-zA-Z0-9_]/.test(name)) {
    name = toCamelCase(label);
  }

  // Normalize type
  let type = String(raw.type || "text").toLowerCase().trim();
  if (!VALID_FIELD_TYPES.has(type)) {
    type = "text";
  }

  const field = {
    name,
    label,
    type,
    required: Boolean(raw.required),
  };

  // Only include options for select type
  if (type === "select" && Array.isArray(raw.options) && raw.options.length > 0) {
    field.options = raw.options.map(o => String(o).trim()).filter(Boolean);
  }

  return field;
}

/**
 * Validate and normalize the full AI response.
 *
 * @param {string} responseText - Raw text from OpenAI
 * @returns {{ bundleName: string, modules: Array }}
 * @throws {Error} if response is invalid
 */
function parseAIResponse(responseText) {
  if (!responseText || typeof responseText !== "string") {
    throw new Error("Empty response from AI");
  }

  // Strip code fences if present
  const cleaned = stripCodeFences(responseText);

  // Parse JSON
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    console.error("[AI/ResponseParser] JSON parse failed. Raw response (first 500 chars):", cleaned.substring(0, 500));
    throw new Error("AI returned invalid JSON. Please retry.");
  }

  // Validate top-level structure
  if (!parsed || typeof parsed !== "object") {
    throw new Error("AI response is not a valid object");
  }

  const bundleName = String(parsed.bundleName || parsed.bundle_name || "AI Generated Bundle").trim();

  if (!Array.isArray(parsed.modules) || parsed.modules.length === 0) {
    throw new Error("AI could not identify any modules in this document. Try a more structured document.");
  }

  // Validate and normalize each module
  const modules = [];
  for (const rawModule of parsed.modules) {
    if (!rawModule || typeof rawModule !== "object") continue;

    const name = String(rawModule.name || "").trim();
    if (!name) continue;

    const icon = String(rawModule.icon || "📋").substring(0, 4);

    let fields = [];
    if (Array.isArray(rawModule.fields)) {
      fields = rawModule.fields
        .map(normalizeField)
        .filter(Boolean);
    }

    if (fields.length === 0) continue; // Skip modules with no valid fields

    // Deduplicate field names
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

  return { bundleName, modules };
}

module.exports = { parseAIResponse, stripCodeFences, toCamelCase };
