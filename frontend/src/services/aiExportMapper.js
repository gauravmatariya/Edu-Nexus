/**
 * aiExportMapper.js
 *
 * AI-powered data mapping service for Smart Export.
 *
 * Responsibilities:
 *  1. mapDataToSchema()  — uses Gemini API (free) to intelligently map current
 *                          form values to a target export schema.
 *  2. fallbackMapper()   — pure JS fuzzy-string similarity as a backup when
 *                          the AI API is unavailable or rate-limited.
 *  3. filterDataBySchema() — strict exclusion: strips ALL keys from mapped
 *                            data that are not in the target schema. This is
 *                            the final guard before any file is generated.
 *  4. generateExportCSV()  — converts a filtered data object to CSV blob.
 *  5. generateExportJSON() — converts a filtered data object to JSON blob.
 */

// ── Utility: string similarity (Dice coefficient) ──────────────────────────
function diceCoefficient(a, b) {
  if (!a || !b) return 0;
  const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, " ").trim();
  const na = normalize(a);
  const nb = normalize(b);
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return 0;
  const getBigrams = (s) => {
    const bigrams = new Set();
    for (let i = 0; i < s.length - 1; i++) bigrams.add(s.slice(i, i + 2));
    return bigrams;
  };
  const ba = getBigrams(na);
  const bb = getBigrams(nb);
  let intersection = 0;
  ba.forEach((g) => { if (bb.has(g)) intersection++; });
  return (2 * intersection) / (ba.size + bb.size);
}

// ── Pure JS fallback mapper ─────────────────────────────────────────────────
/**
 * For each field in targetFields, find the best-matching key in currentValues
 * using Dice coefficient similarity. Returns an object keyed by target field names.
 */
export function fallbackMapper(currentValues, targetFields) {
  const sourceKeys = Object.keys(currentValues);
  const result = {};
  targetFields.forEach((targetField) => {
    const targetKey = targetField.name;
    const targetLabel = targetField.label || targetKey;
    let bestKey = null;
    let bestScore = 0;
    sourceKeys.forEach((srcKey) => {
      const scoreByName  = diceCoefficient(srcKey, targetKey);
      const scoreByLabel = diceCoefficient(srcKey, targetLabel);
      const score = Math.max(scoreByName, scoreByLabel);
      if (score > bestScore) {
        bestScore = score;
        bestKey = srcKey;
      }
    });
    // Only map if similarity > 40% to avoid bad matches
    if (bestScore >= 0.4 && bestKey !== null) {
      result[targetKey] = currentValues[bestKey];
    } else {
      result[targetKey] = "";
    }
  });
  return result;
}

// ── Strict schema filter (The Exclusion Rule) ───────────────────────────────
/**
 * Given any data object, return a new object containing ONLY the keys
 * that exist in targetFields. All other data is dropped.
 * @param {Object} mappedValues - the mapped data
 * @param {Array}  targetFields - array of { name, label } field objects
 * @returns {Object} strictly filtered data
 */
export function filterDataBySchema(mappedValues, targetFields) {
  const allowedKeys = new Set(targetFields.map((f) => f.name));
  const filtered = {};
  allowedKeys.forEach((key) => {
    filtered[key] = mappedValues[key] !== undefined ? mappedValues[key] : "";
  });
  return filtered;
}

// ── AI Mapper (Gemini API) ──────────────────────────────────────────────────
/**
 * Sends the current form data and target schema to Gemini API for intelligent mapping.
 * On failure, falls back to `fallbackMapper`.
 *
 * @param {Object} currentValues  - { fieldName: value, ... }
 * @param {Array}  targetFields   - [{ name, label, type }, ...]
 * @returns {Promise<Object>}     - { mappedTargetFieldName: value, ... }
 */
export async function mapDataToSchema(currentValues, targetFields) {
  const apiKey = process.env.REACT_APP_GEMINI_API_KEY;

  if (!apiKey) {
    console.warn("[aiExportMapper] No REACT_APP_GEMINI_API_KEY found. Using fallback mapper.");
    return fallbackMapper(currentValues, targetFields);
  }

  const prompt = `You are a data mapping assistant.

SOURCE DATA (current form values as JSON):
${JSON.stringify(currentValues, null, 2)}

TARGET SCHEMA (fields that must exist in the output):
${JSON.stringify(targetFields.map(f => ({ name: f.name, label: f.label })), null, 2)}

TASK:
Map each value from the source data to the closest matching field in the target schema.
Rules:
1. Output ONLY a valid JSON object.
2. Use ONLY the target schema field names as keys.
3. If no source field matches a target field, use an empty string "".
4. Do NOT include any field that is not in the target schema.
5. Do NOT add explanation text. Output raw JSON only.`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
        }),
      }
    );

    if (!response.ok) throw new Error(`Gemini API error: ${response.status}`);

    const data = await response.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    // Strip markdown code fences if present
    const jsonStr = raw.replace(/```json\n?/gi, "").replace(/```\n?/gi, "").trim();
    const mapped = JSON.parse(jsonStr);

    // Final strict filter to guarantee schema adherence
    return filterDataBySchema(mapped, targetFields);
  } catch (err) {
    console.warn("[aiExportMapper] AI mapping failed, using fallback:", err.message);
    return filterDataBySchema(fallbackMapper(currentValues, targetFields), targetFields);
  }
}

// ── CSV Generator ────────────────────────────────────────────────────────────
/**
 * Converts a filtered data object into a downloadable CSV blob.
 * @param {Object} data   - { fieldName: value }
 * @param {Array}  fields - [{ name, label }] for column headers
 * @returns {Blob}
 */
export function generateExportCSV(data, fields) {
  const headers = fields.map((f) => `"${(f.label || f.name).replace(/"/g, '""')}"`).join(",");
  const values  = fields.map((f) => {
    const val = data[f.name] ?? "";
    return `"${String(val).replace(/"/g, '""')}"`;
  }).join(",");
  const csvContent = `${headers}\n${values}`;
  return new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
}

// ── JSON Generator ───────────────────────────────────────────────────────────
/**
 * Converts a filtered data object into a downloadable JSON blob.
 * @param {Object} data - { fieldName: value }
 * @returns {Blob}
 */
export function generateExportJSON(data) {
  return new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
}

// ── Main export orchestrator ─────────────────────────────────────────────────
/**
 * Full smart export pipeline:
 * 1. AI-map current values → target schema
 * 2. Strict filter
 * 3. Generate file blob
 *
 * @param {Object}  currentValues  - raw form values
 * @param {Array}   targetFields   - target schema [{ name, label, type }]
 * @param {"csv"|"json"} format    - output format
 * @returns {Promise<{ blob: Blob, filename: string }>}
 */
export async function smartExport(currentValues, targetFields, format = "csv", moduleName = "export") {
  const mapped   = await mapDataToSchema(currentValues, targetFields);
  const filtered = filterDataBySchema(mapped, targetFields);
  const slug     = moduleName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const ts       = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    return { blob: generateExportJSON(filtered), filename: `${slug}_${ts}.json` };
  }
  return { blob: generateExportCSV(filtered, targetFields), filename: `${slug}_${ts}.csv` };
}
