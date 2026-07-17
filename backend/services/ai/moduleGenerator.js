/**
 * services/ai/moduleGenerator.js - Convert AI output to EduNexus module objects.
 *
 * Takes validated AI response and produces module objects compatible with
 * the POST /api/modules endpoint (matches backend/models/Module.js schema).
 */

/**
 * Generate a unique moduleId.
 * @param {string} name - Module name
 * @returns {string}
 */
function generateModuleId(name) {
  const base = String(name || "module")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .substring(0, 40) || "module";
  return `ai_${base}_${Date.now().toString(36)}`;
}

/**
 * Convert an array of AI-analyzed modules to EduNexus-compatible module objects.
 *
 * @param {Array} aiModules - Validated modules from responseParser
 * @param {object} options
 * @returns {Array} - Module objects ready for POST /api/modules
 */
function generateModules(aiModules, options = {}) {
  const preferredSingleName = options.preferredSingleName;

  return aiModules.map((mod) => {
    const moduleName = preferredSingleName && aiModules.length === 1 ? preferredSingleName : mod.name;
    const moduleId = generateModuleId(moduleName);

    return {
      moduleId,
      name: moduleName,
      icon: mod.icon || "\uD83D\uDCCB",
      sheetSection: moduleName,
      fields: mod.fields.map((f) => ({
        name: f.name,
        label: f.label,
        type: f.type,
        required: Boolean(f.required),
        options: f.options || [],
      })),
      isDefault: false,
      role_access: ["faculty", "student"],
    };
  });
}

module.exports = { generateModules, generateModuleId };
