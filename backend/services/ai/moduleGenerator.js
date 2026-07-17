/**
 * services/ai/moduleGenerator.js — Convert AI output to EduNexus module objects.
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
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .substring(0, 40);
  return `ai_${base}_${Date.now().toString(36)}`;
}

/**
 * Convert an array of AI-analyzed modules to EduNexus-compatible module objects.
 *
 * @param {Array} aiModules - Validated modules from responseParser
 * @returns {Array} - Module objects ready for POST /api/modules
 */
function generateModules(aiModules) {
  return aiModules.map(mod => {
    const moduleId = generateModuleId(mod.name);

    return {
      moduleId,
      name: mod.name,
      icon: mod.icon || "📋",
      sheetSection: mod.name,
      fields: mod.fields.map(f => ({
        name:     f.name,
        label:    f.label,
        type:     f.type,
        required: Boolean(f.required),
        options:  f.options || [],
      })),
      isDefault: false,
      role_access: ["faculty", "student"],
    };
  });
}

module.exports = { generateModules, generateModuleId };
