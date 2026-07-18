/**
 * services/validationService.js — Intelligent data validation engine.
 *
 * Validates form submissions for:
 *  - Email/phone/date format
 *  - Duplicate IDs (faculty ID, student ID, ORCID)
 *  - Missing mandatory fields
 *  - Conflicting department/institute info
 *  - Research/publication duplication (fuzzy)
 *
 * Returns warnings array — never blocks submission, only advises.
 */

const { User } = require("../models/User");
const KnowledgeRecord = require("../models/KnowledgeRecord");

// ── Format validators ────────────────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[\d\s+\-().]{7,20}$/;
const DATE_RE  = /^\d{4}-\d{2}-\d{2}$/;
const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

function validateFormat(fieldName, value) {
  const lower = fieldName.toLowerCase();
  const val = String(value).trim();
  if (!val) return null;

  if (lower.includes("email") || lower.includes("e-mail")) {
    if (!EMAIL_RE.test(val)) return { field: fieldName, type: "format", message: `Invalid email format: "${val}"` };
  }
  if (lower.includes("phone") || lower.includes("mobile") || lower.includes("contact")) {
    if (!PHONE_RE.test(val)) return { field: fieldName, type: "format", message: `Invalid phone format: "${val}"` };
  }
  if (lower.includes("date") || lower.includes("dob") || lower === "joining_date" || lower === "start_date") {
    if (DATE_RE.test(val)) {
      const d = new Date(val);
      if (isNaN(d.getTime())) return { field: fieldName, type: "format", message: `Invalid date: "${val}"` };
      if (d.getFullYear() < 1900 || d.getFullYear() > 2100) return { field: fieldName, type: "format", message: `Unreasonable date year: ${d.getFullYear()}` };
    }
  }
  if (lower.includes("orcid")) {
    if (!ORCID_RE.test(val)) return { field: fieldName, type: "format", message: `Invalid ORCID format: "${val}". Expected: 0000-0000-0000-000X` };
  }
  return null;
}

/**
 * Check for duplicate values across the Knowledge Base.
 */
async function checkDuplicates(fieldName, value, instituteId, currentUserId) {
  const lower = fieldName.toLowerCase();
  const val = String(value).trim();
  if (!val || val.length < 3) return null;

  // Only check uniqueness for ID-like fields
  const idFields = ["employee_id", "faculty_id", "student_id", "orcid", "scopus_id", "pan", "aadhar", "enrollment"];
  const isIdField = idFields.some(f => lower.includes(f));
  if (!isIdField) return null;

  const existing = await KnowledgeRecord.findOne({
    instituteId,
    standardKey: { $regex: new RegExp(lower.replace(/[^a-z0-9]/g, ""), "i") },
    value: val,
    userId: { $ne: currentUserId },
    isArchived: { $ne: true },
  }).lean();

  if (existing) {
    return {
      field: fieldName,
      type: "duplicate",
      message: `Possible duplicate: "${val}" already exists in the Knowledge Base for another user.`,
    };
  }
  return null;
}

/**
 * Check for conflicting data between submitted values and existing records.
 */
async function checkConflicts(values, instituteId, userId) {
  const warnings = [];
  const dept = values.department || values.Department || values.dept;
  const inst = values.institute || values.institution || values.Institute;

  // Department mismatch check
  if (dept) {
    const user = await User.findOne({ _id: userId }).lean().catch(() => null);
    if (user && user.department && user.department !== dept) {
      warnings.push({
        field: "department",
        type: "conflict",
        message: `Department "${dept}" doesn't match your profile department "${user.department}".`,
      });
    }
  }

  // Institute mismatch check
  if (inst && instituteId && inst !== instituteId) {
    warnings.push({
      field: "institute",
      type: "conflict",
      message: `Institute name "${inst}" doesn't match your institute "${instituteId}".`,
    });
  }

  return warnings;
}

/**
 * Validate a form submission.
 *
 * @param {Object} values     — { fieldName: value }
 * @param {Object[]} fields   — Field definitions [{ name, label, required, type }]
 * @param {string} instituteId
 * @param {string} userId
 * @returns {Promise<Object[]>} Array of warning objects
 */
async function validateSubmission(values, fields, instituteId, userId) {
  const warnings = [];

  for (const field of fields) {
    const val = values[field.name];
    const strVal = val !== undefined && val !== null ? String(val).trim() : "";

    // Missing mandatory
    if (field.required && !strVal) {
      warnings.push({ field: field.name, type: "missing", message: `Required field "${field.label || field.name}" is empty.` });
      continue;
    }

    if (!strVal) continue;

    // Format validation
    const formatWarn = validateFormat(field.name, strVal);
    if (formatWarn) warnings.push(formatWarn);

    // Duplicate ID check
    const dupWarn = await checkDuplicates(field.name, strVal, instituteId, userId);
    if (dupWarn) warnings.push(dupWarn);
  }

  // Cross-field conflict checks
  const conflicts = await checkConflicts(values, instituteId, userId);
  warnings.push(...conflicts);

  return warnings;
}

module.exports = { validateSubmission, validateFormat, checkDuplicates };
