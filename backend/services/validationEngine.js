/**
 * services/validationEngine.js — Enterprise field and cross-field validation.
 *
 * Pure, stateless service. No DB reads — all context is passed in.
 *
 * Usage:
 *   const { validateRecord } = require('./validationEngine');
 *   const result = validateRecord(moduleFields, formValues, crossFieldRules);
 *
 * Returns:
 *   { isValid: boolean, errors: [{field, code, message, severity}] }
 *
 * Severity levels:
 *   'error'   — blocks submission
 *   'warning' — advisory only (does not block)
 *   'info'    — informational
 */

// ─────────────────────────────────────────────────────────────────────────────
// Regex constants
// ─────────────────────────────────────────────────────────────────────────────
const EMAIL_RE       = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const PHONE_RE       = /^\+?[\d\s\-().]{7,20}$/;
const URL_RE         = /^https?:\/\/[^\s$.?#].[^\s]*$/i;
const ACADEMIC_YR_RE = /^\d{4}-\d{2}$/;   // e.g. 2023-24
const YEAR_RE        = /^\d{4}$/;

const CURRENT_YEAR = new Date().getFullYear();

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function isEmpty(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string")  return value.trim() === "";
  if (Array.isArray(value))      return value.length === 0;
  return false;
}

function error(field, code, message) {
  return { field, code, message, severity: "error" };
}
function warning(field, code, message) {
  return { field, code, message, severity: "warning" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-field validation
// ─────────────────────────────────────────────────────────────────────────────
function validateField(field, value, allValues) {
  const errors = [];
  const cfg    = field.validationConfig || {};
  const label  = field.label || field.name;

  // ── Conditional visibility ────────────────────────────────────────────────
  // If the field depends on another field's value, skip validation when hidden
  if (cfg.dependsOn) {
    const parentVal = allValues[cfg.dependsOn];
    if (cfg.dependsValue && String(parentVal) !== String(cfg.dependsValue)) {
      return errors; // field is hidden — skip
    }
  }

  // ── Required check ────────────────────────────────────────────────────────
  if (field.required && isEmpty(value)) {
    errors.push(error(field.name, "REQUIRED", `${label} is required.`));
    return errors; // No point validating empty required fields further
  }

  // Skip type validations if value is empty (and not required)
  if (isEmpty(value)) return errors;

  const strVal = String(value).trim();

  // ── Type-specific validations ─────────────────────────────────────────────
  switch (field.type) {
    case "text":
    case "textarea":
    case "richtext": {
      if (cfg.minLength !== null && strVal.length < cfg.minLength) {
        errors.push(error(field.name, "MIN_LENGTH",
          `${label} must be at least ${cfg.minLength} characters.`));
      }
      if (cfg.maxLength !== null && strVal.length > cfg.maxLength) {
        errors.push(error(field.name, "MAX_LENGTH",
          `${label} must not exceed ${cfg.maxLength} characters.`));
      }
      if (cfg.pattern) {
        try {
          const re = new RegExp(cfg.pattern);
          if (!re.test(strVal)) {
            errors.push(error(field.name, "PATTERN",
              cfg.patternHint || `${label} format is invalid.`));
          }
        } catch { /* ignore invalid regex */ }
      }
      break;
    }

    case "number": {
      const num = Number(value);
      if (isNaN(num)) {
        errors.push(error(field.name, "NOT_A_NUMBER", `${label} must be a valid number.`));
        break;
      }
      if (cfg.integerOnly && !Number.isInteger(num)) {
        errors.push(error(field.name, "INTEGER_ONLY", `${label} must be a whole number.`));
      }
      if (cfg.min !== null && num < cfg.min) {
        errors.push(error(field.name, "MIN_VALUE", `${label} must be at least ${cfg.min}.`));
      }
      if (cfg.max !== null && num > cfg.max) {
        errors.push(error(field.name, "MAX_VALUE", `${label} must not exceed ${cfg.max}.`));
      }
      break;
    }

    case "email": {
      if (!EMAIL_RE.test(strVal)) {
        errors.push(error(field.name, "INVALID_EMAIL", `${label} must be a valid email address.`));
      }
      break;
    }

    case "phone": {
      if (!PHONE_RE.test(strVal)) {
        errors.push(error(field.name, "INVALID_PHONE",
          `${label} must be a valid phone number (7–20 digits).`));
      }
      break;
    }

    case "url": {
      if (!URL_RE.test(strVal)) {
        errors.push(error(field.name, "INVALID_URL", `${label} must be a valid URL (http/https).`));
      }
      break;
    }

    case "date": {
      const parsed = Date.parse(strVal);
      if (isNaN(parsed)) {
        errors.push(error(field.name, "INVALID_DATE", `${label} must be a valid date.`));
        break;
      }
      const d = new Date(parsed);
      if (cfg.noFuture && d > new Date()) {
        errors.push(error(field.name, "NO_FUTURE_DATE", `${label} cannot be a future date.`));
      }
      if (cfg.noPast && d < new Date()) {
        errors.push(error(field.name, "NO_PAST_DATE", `${label} cannot be a past date.`));
      }
      if (cfg.minDate && d < new Date(cfg.minDate)) {
        errors.push(error(field.name, "DATE_TOO_EARLY", `${label} must be on or after ${cfg.minDate}.`));
      }
      if (cfg.maxDate && d > new Date(cfg.maxDate)) {
        errors.push(error(field.name, "DATE_TOO_LATE", `${label} must be on or before ${cfg.maxDate}.`));
      }
      break;
    }

    case "year": {
      if (!YEAR_RE.test(strVal)) {
        errors.push(error(field.name, "INVALID_YEAR", `${label} must be a 4-digit year.`));
        break;
      }
      const yr = parseInt(strVal, 10);
      if (yr < 1900 || yr > CURRENT_YEAR + 5) {
        errors.push(error(field.name, "YEAR_OUT_OF_RANGE",
          `${label} must be between 1900 and ${CURRENT_YEAR + 5}.`));
      }
      break;
    }

    case "month": {
      // Accept YYYY-MM or month names
      const monthRE = /^\d{4}-\d{2}$/;
      if (!monthRE.test(strVal) && isNaN(Date.parse(`${strVal} 1`))) {
        errors.push(error(field.name, "INVALID_MONTH", `${label} must be a valid month (YYYY-MM).`));
      }
      break;
    }

    case "select":
    case "radio": {
      const allowed = cfg.allowedValues?.length
        ? cfg.allowedValues
        : (field.options || field.inferredOptions || []);
      if (allowed.length > 0 && !allowed.includes(strVal)) {
        errors.push(error(field.name, "INVALID_OPTION",
          `"${strVal}" is not a valid option for ${label}.`));
      }
      break;
    }

    case "checklist": {
      const checked = Array.isArray(value) ? value : [];
      const minC    = cfg.minChecked || 0;
      if (field.required && checked.length === 0) {
        errors.push(error(field.name, "REQUIRED", `${label} requires at least one selection.`));
      } else if (minC > 0 && checked.length < minC) {
        errors.push(error(field.name, "MIN_CHECKED",
          `${label} requires at least ${minC} selections.`));
      }
      break;
    }

    default:
      break;
  }

  return errors;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-field academic context validation
// ─────────────────────────────────────────────────────────────────────────────
function crossFieldValidate(moduleFields, formValues) {
  const errors = [];
  const fields  = new Map(moduleFields.map(f => [f.name, f]));
  const get     = (name) => formValues[name];
  const has     = (name) => !isEmpty(formValues[name]);

  // ── 1. Date range coherence ───────────────────────────────────────────────
  const START_FIELDS  = ["startDate", "projectStartDate", "fromDate", "from"];
  const END_FIELDS    = ["completionDate", "endDate", "toDate", "to", "projectCompletionDate"];
  const SANCTION_FIELDS = ["sanctionDate", "projectSanctionDate"];

  let startDate, endDate, sanctionDate;
  for (const f of START_FIELDS)   { if (has(f)) { startDate   = new Date(get(f)); break; } }
  for (const f of END_FIELDS)     { if (has(f)) { endDate     = new Date(get(f)); break; } }
  for (const f of SANCTION_FIELDS){ if (has(f)) { sanctionDate = new Date(get(f)); break; } }

  if (startDate && endDate && !isNaN(startDate) && !isNaN(endDate)) {
    if (endDate < startDate) {
      errors.push(error("endDate", "DATE_RANGE",
        "End date must be on or after the start date."));
    }
  }
  if (sanctionDate && startDate && !isNaN(sanctionDate) && !isNaN(startDate)) {
    if (sanctionDate > startDate) {
      errors.push(warning("sanctionDate", "SANCTION_AFTER_START",
        "Sanction date is after the project start date — please verify."));
    }
  }

  // ── 2. Financial consistency ───────────────────────────────────────────────
  const COST_FIELDS     = ["totalProjectCost", "projectCost", "grantAmount", "totalCost"];
  const UTILIZED_FIELDS = ["amountUtilized", "utilizedAmount", "expenditure"];

  let cost, utilized;
  for (const f of COST_FIELDS)     { if (has(f) && !isNaN(Number(get(f)))) { cost     = Number(get(f)); break; } }
  for (const f of UTILIZED_FIELDS) { if (has(f) && !isNaN(Number(get(f)))) { utilized = Number(get(f)); break; } }

  if (cost !== undefined && utilized !== undefined && utilized > cost) {
    errors.push(error("amountUtilized", "OVER_BUDGET",
      `Amount utilized (${utilized}) cannot exceed total project cost (${cost}).`));
  }

  // ── 3. Academic year format ────────────────────────────────────────────────
  const ACAD_YEAR_FIELDS = ["academicYear", "yearOfAdmission", "batchYear"];
  for (const f of ACAD_YEAR_FIELDS) {
    if (has(f) && !ACADEMIC_YR_RE.test(String(get(f)).trim())) {
      errors.push(error(f, "ACADEMIC_YEAR_FORMAT",
        `Academic year must follow the format YYYY-YY (e.g. 2023-24).`));
    }
  }

  // ── 4. Conditional required fields ────────────────────────────────────────
  // Government-funded projects should have a scheme code
  if (has("agencyType") && String(get("agencyType")).toLowerCase() === "government") {
    if (!has("schemeName") && fields.has("schemeName")) {
      errors.push(warning("schemeName", "CONDITIONAL_REQUIRED",
        "Scheme Name is recommended for Government-funded projects."));
    }
  }

  // ── 5. Duplicate field check (co-authors / investigators) ─────────────────
  const CO_FIELDS = ["authors", "investigators", "coAuthors", "coInvestigators"];
  for (const f of CO_FIELDS) {
    if (has(f)) {
      const items = String(get(f)).split(/[,;]/).map(s => s.trim().toLowerCase());
      const dups  = items.filter((item, i) => item && items.indexOf(item) !== i);
      if (dups.length > 0) {
        errors.push(warning(f, "DUPLICATE_ENTRIES",
          `Duplicate entries found in ${fields.get(f)?.label || f}: ${dups.join(", ")}`));
      }
    }
  }

  return errors;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validate all fields + cross-field rules for a record.
 *
 * @param {Array}  moduleFields   — Module.fields array from MongoDB
 * @param {Object} formValues     — ActivityRecord.formFields key→value map
 * @param {Object} opts
 * @param {boolean} opts.crossField — Run cross-field validation (default: true)
 * @returns {{ isValid: boolean, errors: Array, warnings: Array }}
 */
function validateRecord(moduleFields = [], formValues = {}, { crossField = true } = {}) {
  const allErrors = [];

  // Field-level
  for (const field of moduleFields) {
    const value  = formValues[field.name];
    const errs   = validateField(field, value, formValues);
    allErrors.push(...errs);
  }

  // Cross-field
  if (crossField) {
    const crossErrs = crossFieldValidate(moduleFields, formValues);
    allErrors.push(...crossErrs);
  }

  const errors   = allErrors.filter(e => e.severity === "error");
  const warnings = allErrors.filter(e => e.severity !== "error");

  return {
    isValid:  errors.length === 0,
    errors,
    warnings,
    all:      allErrors,
  };
}

/**
 * Validate a single field value in isolation (for real-time feedback).
 */
function validateSingleField(field, value, allValues = {}) {
  return validateField(field, value, allValues);
}

module.exports = { validateRecord, validateSingleField, crossFieldValidate };
