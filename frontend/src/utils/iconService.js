/**
 * iconService.js
 * 
 * Automatically assigns an appropriate emoji icon based on keyword matching
 * within a given collection or module name.
 */

const KEYWORD_ICON_MAP = [
  // Academic & Research
  { pattern: /research|investigation|study|analysis/i, icon: "🔬" },
  { pattern: /patent|intellectual property|ipr|copyright/i, icon: "📜" },
  { pattern: /publication|paper|journal|article|preprint/i, icon: "📄" },
  { pattern: /book|chapter|textbook|monograph/i, icon: "📚" },
  { pattern: /conference|symposium|proceeding|congress/i, icon: "🎤" },
  { pattern: /grant|funding|sponsorship|seed money|fellowship|scholarship/i, icon: "💰" },
  
  // Faculty & Students
  { pattern: /faculty|teacher|professor|staff|educator|instructor/i, icon: "🧑‍🏫" },
  { pattern: /student|scholar|pupil|learner|undergraduate|postgraduate/i, icon: "🧑‍🎓" },
  { pattern: /alumni|graduates|convocation/i, icon: "🎓" },
  { pattern: /phd|doctoral|thesis|dissertation/i, icon: "🎓" },
  
  // Events & Training
  { pattern: /workshop|training|fdp|sttp|skill|bootcamp/i, icon: "📈" },
  { pattern: /seminar|webinar|guest lecture|talk|keynote/i, icon: "🗣️" },
  { pattern: /sports|games|athletics|tournament|championship/i, icon: "🏅" },
  { pattern: /cultural|festival|event|celebration|competition/i, icon: "🎭" },
  { pattern: /hackathon|coding|programming/i, icon: "💻" },
  { pattern: /exhibition|expo|fair|showcase/i, icon: "🎪" },
  
  // Admin & Infrastructure
  { pattern: /department|institute|college|university|school/i, icon: "🏢" },
  { pattern: /library|resources|archive|repository/i, icon: "📚" },
  { pattern: /laboratory|equipment|infrastructure|facility/i, icon: "🧪" },
  { pattern: /finance|budget|expenditure|accounting|audit|invoice/i, icon: "💵" },
  { pattern: /hostel|accommodation|dormitory/i, icon: "🛏️" },
  { pattern: /transport|bus|vehicle|fleet/i, icon: "🚌" },
  { pattern: /canteen|cafeteria|food|mess/i, icon: "🍽️" },
  
  // Careers & Industry
  { pattern: /placement|recruitment|internship|career|job|employment/i, icon: "💼" },
  { pattern: /consultancy|industry|corporate|company/i, icon: "🤝" },
  { pattern: /collaboration|mou|partnership|alliance/i, icon: "🤝" },
  { pattern: /startup|incubation|entrepreneurship|innovation/i, icon: "🚀" },
  
  // Assessment & Achievements
  { pattern: /award|recognition|achievement|honor|medal|prize/i, icon: "🏆" },
  { pattern: /examination|result|grade|assessment|test|quiz/i, icon: "📝" },
  { pattern: /attendance|timetable|schedule|calendar|roster/i, icon: "📅" },
  { pattern: /admission|enrollment|registration|intake/i, icon: "👤" },
  
  // Accreditations & Govt
  { pattern: /nba|naac|nirf|ranking|accreditation|certification|iso/i, icon: "🌟" },
  { pattern: /government|ministry|ugc|aicte|policy|regulation|compliance/i, icon: "🏛️" },
  
  // IT & Systems
  { pattern: /software|hardware|network|server|system|it|tech/i, icon: "🖥️" },
  { pattern: /database|storage|backup/i, icon: "🗄️" },
  { pattern: /security|cyber|firewall|privacy/i, icon: "🛡️" },
  { pattern: /support|helpdesk|ticket|maintenance/i, icon: "🛠️" },
  
  // General Data
  { pattern: /report|summary|minutes|brief/i, icon: "📑" },
  { pattern: /document|file|record|log|register/i, icon: "📁" },
  { pattern: /data|statistics|metrics|dashboard|analytics/i, icon: "📊" },
  { pattern: /feedback|survey|evaluation|review|rating/i, icon: "📋" },
  { pattern: /meeting|committee|council|board/i, icon: "👥" },
  { pattern: /project|assignment|task/i, icon: "📋" },
  { pattern: /profile|portfolio|resume|cv/i, icon: "📄" },
  { pattern: /plan|strategy|roadmap/i, icon: "🗺️" },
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
