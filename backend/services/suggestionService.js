/**
 * services/suggestionService.js — Proactive AI suggestion engine.
 *
 * Analyzes institutional data to surface actionable suggestions:
 *  - Missing faculty profile fields
 *  - Incomplete module submissions
 *  - Stale/outdated records
 *  - Profile improvement suggestions
 *  - Missing accreditation evidence
 *
 * All suggestions are non-destructive recommendations.
 */

const { User }         = require("../models/User");
const AssignedModule   = require("../models/AssignedModule");
const KnowledgeRecord  = require("../models/KnowledgeRecord");
const ModuleTemplate   = require("../models/ModuleTemplate");
const cache            = require("../config/cache");

// ── Key profile fields that should be filled ─────────────────────────────
const IMPORTANT_PROFILE_FIELDS = [
  { key: "department",     label: "Department" },
  { key: "designation",    label: "Designation" },
  { key: "qualification",  label: "Qualification" },
  { key: "specialization", label: "Specialization" },
  { key: "experience",     label: "Experience" },
  { key: "phone",          label: "Phone Number" },
];

/**
 * Generate suggestions for a specific user.
 */
async function getUserSuggestions(userId, instituteId, role) {
  const cacheKey = `suggestions_${userId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const suggestions = [];

  // 1. Profile completeness
  const user = await User.findById(userId).lean().catch(() => null);
  if (user) {
    for (const field of IMPORTANT_PROFILE_FIELDS) {
      if (!user[field.key] || String(user[field.key]).trim() === "") {
        suggestions.push({
          id: `profile_${field.key}`,
          category: "profile",
          priority: "medium",
          icon: "👤",
          title: `Complete your ${field.label}`,
          description: `Your ${field.label} is missing from your profile. Complete it to improve auto-fill accuracy.`,
          action: { type: "navigate", view: "userProfile" },
        });
      }
    }
  }

  // 2. Pending assigned modules
  if (role === "faculty" || role === "student") {
    const pending = await AssignedModule.find({
      userId,
      status: { $in: ["pending", "in_progress"] },
    }).lean();

    if (pending.length > 0) {
      suggestions.push({
        id: "pending_modules",
        category: "tasks",
        priority: "high",
        icon: "📋",
        title: `${pending.length} module${pending.length !== 1 ? "s" : ""} pending`,
        description: `You have ${pending.length} assigned module${pending.length !== 1 ? "s" : ""} waiting for completion.`,
        action: { type: "navigate", view: "assignedModules" },
      });
    }

    // In-progress modules that haven't been updated in 7+ days
    const staleModules = pending.filter(m => {
      if (m.status !== "in_progress") return false;
      const updated = new Date(m.updatedAt || m.createdAt);
      return (Date.now() - updated.getTime()) > 7 * 24 * 60 * 60 * 1000;
    });
    if (staleModules.length > 0) {
      suggestions.push({
        id: "stale_modules",
        category: "tasks",
        priority: "medium",
        icon: "⏰",
        title: `${staleModules.length} module${staleModules.length !== 1 ? "s" : ""} need attention`,
        description: `These modules haven't been updated in over a week. Consider completing them.`,
        action: { type: "navigate", view: "assignedModules" },
      });
    }
  }

  // 3. Knowledge Base gaps (for admin)
  if (["super_admin", "university_admin", "institute_admin", "admin"].includes(role)) {
    const kbQuery = instituteId ? { instituteId } : {};
    const [totalKB, recentKB, templateCount, pendingSubmissions] = await Promise.all([
      KnowledgeRecord.countDocuments({ ...kbQuery, isArchived: { $ne: true } }),
      KnowledgeRecord.countDocuments({
        ...kbQuery,
        isArchived: { $ne: true },
        createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
      }),
      ModuleTemplate.countDocuments(instituteId ? { instituteId } : {}),
      AssignedModule.countDocuments({
        ...(instituteId ? { instituteId } : {}),
        status: { $in: ["pending", "in_progress"] },
      }),
    ]);

    if (totalKB < 50) {
      suggestions.push({
        id: "kb_growth",
        category: "knowledge",
        priority: "medium",
        icon: "🧠",
        title: "Grow your Knowledge Base",
        description: `Only ${totalKB} records in the Knowledge Base. More data improves auto-fill accuracy.`,
        action: { type: "navigate", view: "moduleManager" },
      });
    }

    if (recentKB === 0 && totalKB > 0) {
      suggestions.push({
        id: "kb_stale",
        category: "knowledge",
        priority: "low",
        icon: "📚",
        title: "Knowledge Base hasn't grown recently",
        description: "No new knowledge has been added in the past week. Consider reviewing and updating records.",
        action: null,
      });
    }

    if (templateCount === 0) {
      suggestions.push({
        id: "no_templates",
        category: "templates",
        priority: "high",
        icon: "📄",
        title: "Create your first template",
        description: "Templates enable AI-powered document generation. Upload a document to create one.",
        action: { type: "navigate", view: "moduleManager" },
      });
    }

    if (pendingSubmissions > 10) {
      suggestions.push({
        id: "pending_submissions",
        category: "tasks",
        priority: "high",
        icon: "📬",
        title: `${pendingSubmissions} submissions pending`,
        description: `${pendingSubmissions} faculty/student modules are still incomplete across your institute.`,
        action: { type: "navigate", view: "assignedModules" },
      });
    }
  }

  // 4. Accreditation reminders (generic, always useful)
  const month = new Date().getMonth();
  if (month >= 0 && month <= 2) { // Jan-Mar: AISHE season
    suggestions.push({
      id: "aishe_reminder",
      category: "accreditation",
      priority: "low",
      icon: "🏛️",
      title: "AISHE Data Collection",
      description: "January–March is AISHE submission season. Ensure all faculty and student data is up to date.",
      action: null,
    });
  }

  cache.set(cacheKey, suggestions, 300); // Cache 5 min
  return suggestions;
}

module.exports = { getUserSuggestions };
