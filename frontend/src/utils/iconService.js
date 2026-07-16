/**
 * iconService.js
 * 
 * Automatically assigns an appropriate emoji icon based on keyword matching
 * within a given collection or module name.
 */

const KEYWORD_ICON_MAP = [
  { pattern: /research/i, icon: "🔬" },
  { pattern: /patent/i, icon: "📜" },
  { pattern: /publication/i, icon: "📄" },
  { pattern: /book/i, icon: "📚" },
  { pattern: /workshop/i, icon: "🎓" },
  { pattern: /seminar/i, icon: "🎤" },
  { pattern: /faculty/i, icon: "🧑‍🏫" },
  { pattern: /student/i, icon: "🧑‍🎓" },
  { pattern: /department/i, icon: "🏢" },
  { pattern: /finance/i, icon: "💰" },
  { pattern: /grant/i, icon: "💸" },
  { pattern: /consultancy/i, icon: "🤝" },
  { pattern: /sports/i, icon: "🏆" },
  { pattern: /library/i, icon: "📚" },
  { pattern: /laboratory/i, icon: "🧪" },
  { pattern: /placement/i, icon: "💼" },
  { pattern: /attendance/i, icon: "📅" },
  { pattern: /examination/i, icon: "📋" },
  { pattern: /admission/i, icon: "👤" },
  { pattern: /nba/i, icon: "📦" },
  { pattern: /naac/i, icon: "🗂️" },
  { pattern: /government/i, icon: "🏛️" },
  { pattern: /report/i, icon: "📑" },
  { pattern: /document/i, icon: "📄" },
  { pattern: /data/i, icon: "🗄️" },
];

/**
 * Returns the most relevant icon for a given name string.
 * Uses priority mapping based on the order in KEYWORD_ICON_MAP.
 * 
 * @param {string} name - The name of the collection, module, or form.
 * @returns {string} The matched emoji icon, or the default folder icon if no match.
 */
export const autoSelectIcon = (name) => {
  if (!name || typeof name !== "string") {
    return "🗂️"; // Default fallback
  }

  for (const mapping of KEYWORD_ICON_MAP) {
    if (mapping.pattern.test(name)) {
      return mapping.icon;
    }
  }

  return "🗂️"; // Default fallback
};
