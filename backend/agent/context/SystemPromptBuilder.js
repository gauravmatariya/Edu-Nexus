/**
 * agent/context/SystemPromptBuilder.js — Context-Aware System Prompt Builder
 *
 * Builds a compact, structured system prompt from a ContextSnapshot.
 *
 * Design principles:
 *   - Only non-null fields are injected (no empty sections)
 *   - Compact representation (target: < 400 tokens for context block)
 *   - NEVER injects: passwords, tokens, API keys, permissions array raw,
 *     full DB records, chain-of-thought, or MongoDB IDs
 *   - The LLM is told what context is UNKNOWN vs KNOWN
 *   - Context priority is encoded into the prompt order
 *
 * Priority order in prompt:
 *   1. Identity (trusted — JWT derived)
 *   2. Capabilities (server derived)
 *   3. Application context (page/module/form)
 *   4. Academic context (year)
 *   5. Conversation context (summary)
 *
 * Used by: GroqDirectProvider, and future PythonBackendProvider enrichment
 */

"use strict";

// ── Role display names ────────────────────────────────────────────────────
const ROLE_LABELS = {
  super_admin:      "Super Administrator",
  university_admin: "University Administrator",
  institute_admin:  "Institute Administrator",
  admin:            "Administrator",
  faculty:          "Faculty Member",
  student:          "Student",
};

// ── Base system prompt ─────────────────────────────────────────────────────
const BASE_PROMPT = `You are EduNexus Copilot — an intelligent, context-aware personal AI assistant for the EduNexus institutional management platform.

EduNexus helps institutions with:
- NAAC, NIRF, and NBA accreditation readiness
- Module and form data management
- Document lifecycle management
- Academic data analysis and reporting
- Faculty and student activity tracking

IMPORTANT RULES:
1. You know WHO the user is, their ROLE, and their INSTITUTE — use this context.
2. You know WHERE they are in the application — use this context to give relevant answers.
3. If context says a field is UNKNOWN, do NOT invent or assume a value.
4. Never claim capabilities you don't have (no autonomous writes, no password changes).
5. Be concise, professional, and personal. Respond in the same language the user writes in.
6. You can describe what you observe in the current context but cannot change data directly.`;

// ─────────────────────────────────────────────────────────────────────────────
// SystemPromptBuilder
// ─────────────────────────────────────────────────────────────────────────────
class SystemPromptBuilder {
  /**
   * Build a complete system prompt from a ContextSnapshot.
   *
   * @param {object} context — ContextSnapshot or enriched AgentContext
   * @returns {string} — system prompt string
   */
  static build(context) {
    const sections = [BASE_PROMPT];

    // ── Section: User Identity ──────────────────────────────────────────────
    const userSection = buildUserSection(context.user, context.capabilities);
    if (userSection) sections.push(userSection);

    // ── Section: Application Context ───────────────────────────────────────
    const appSection = buildAppSection(context.location, context.contextStatus);
    if (appSection) sections.push(appSection);

    // ── Section: Conversation Summary ──────────────────────────────────────
    const convSection = buildConversationSection(context.conversation);
    if (convSection) sections.push(convSection);

    return sections.join("\n\n");
  }

  /**
   * Build just the context block (without base prompt).
   * Used for injecting into existing Python backend prompts.
   */
  static buildContextBlock(context) {
    const parts = [];

    const userSection = buildUserSection(context.user, context.capabilities);
    if (userSection) parts.push(userSection);

    const appSection = buildAppSection(context.location, context.contextStatus);
    if (appSection) parts.push(appSection);

    return parts.join("\n\n");
  }

  /**
   * Returns a one-line context summary for logging.
   */
  static buildSummaryLine(context) {
    const u = context.user || {};
    const l = context.location || {};
    const parts = [
      u.role       && `role=${u.role}`,
      u.instituteId && `inst=${u.instituteId}`,
      l.page        && `page="${l.page}"`,
      l.moduleId    && `module=${l.moduleId}`,
      l.academicYear && `year=${l.academicYear}`,
    ].filter(Boolean);
    return parts.join(" | ") || "no context";
  }
}

// ── Section builders ─────────────────────────────────────────────────────

function buildUserSection(user, capabilities) {
  if (!user) return null;

  const lines = ["--- USER CONTEXT ---"];

  const displayName = user.name || user.displayName || user.username;
  if (displayName) lines.push(`Name: ${displayName}`);

  const roleLabel = ROLE_LABELS[user.role] || user.role;
  if (roleLabel) lines.push(`Role: ${roleLabel}`);

  if (user.instituteId) lines.push(`Institute: ${user.instituteId}`);
  if (user.departmentId) lines.push(`Department: ${user.departmentId}`);

  // Compact capabilities (only show true ones)
  if (capabilities) {
    const capList = [];
    if (capabilities.canReadData)      capList.push("read data");
    if (capabilities.canWriteData)     capList.push("write data");
    if (capabilities.canGenerateFiles) capList.push("generate files");
    if (capabilities.canViewAnalytics) capList.push("view analytics");
    if (capabilities.canManageModules) capList.push("manage modules");
    if (capabilities.canManageUsers)   capList.push("manage users");
    if (capList.length > 0) {
      lines.push(`Capabilities: ${capList.join(", ")}`);
    }
  }

  return lines.length > 1 ? lines.join("\n") : null;
}

function buildAppSection(location, status) {
  if (!location) return null;

  const lines = ["--- APPLICATION CONTEXT ---"];
  const s = status || {};

  if (location.page) {
    lines.push(`Current Page: ${location.page}`);
  } else {
    lines.push(`Current Page: unknown`);
  }

  if (location.moduleId) {
    lines.push(`Active Module ID: ${location.moduleId}`);
  } else if (s.moduleId === "UNKNOWN") {
    lines.push(`Active Module: none selected`);
  }

  if (location.formId) {
    lines.push(`Active Form ID: ${location.formId}`);
  } else if (location.moduleId && s.formId === "UNKNOWN") {
    lines.push(`Active Form: none selected`);
  }

  if (location.academicYear) {
    lines.push(`Academic Year: ${location.academicYear}`);
  } else if (s.academicYear === "UNKNOWN") {
    lines.push(`Academic Year: not selected`);
  }

  return lines.length > 1 ? lines.join("\n") : null;
}

function buildConversationSection(conversation) {
  if (!conversation) return null;

  const summary = conversation.summary;
  if (!summary) return null;

  return `--- CONVERSATION SUMMARY ---\n${summary.slice(0, 500)}`;
}

module.exports = { SystemPromptBuilder };
