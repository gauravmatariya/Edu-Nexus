/**
 * ai/config/ConfigValidator.js
 *
 * AI Configuration Validator.
 *
 * Validates the structure and values of the AI module's runtime configuration
 * object before the module is allowed to initialize. Acts as a guard that
 * surfaces misconfiguration early — before any provider is called or any
 * user request is processed.
 *
 * All validation is schema-based and pure (no I/O, no side effects).
 */

"use strict";

/**
 * Schema definition for each AIConfig field.
 *
 * @typedef {Object} FieldSchema
 * @property {boolean}          required   Whether the field must be present & non-null when AI is enabled
 * @property {"string"|"boolean"|"number"|"object"|"any"} type  Expected JS type
 * @property {(v: any) => boolean} [validator]  Optional custom validation fn returning true/false
 * @property {string}           [message]  Human-readable error message if validation fails
 */

/** @type {Record<string, FieldSchema>} */
const CONFIG_SCHEMA = {
  moduleId: {
    required:  true,
    type:      "string",
    validator: (v) => typeof v === "string" && v.trim().length > 0,
    message:   "moduleId must be a non-empty string",
  },
  displayName: {
    required:  true,
    type:      "string",
    validator: (v) => typeof v === "string" && v.trim().length > 0,
    message:   "displayName must be a non-empty string",
  },
  enabled: {
    required:  true,
    type:      "boolean",
    message:   "enabled must be a boolean",
  },
  requestTimeoutMs: {
    required:  false,
    type:      "number",
    validator: (v) => v === null || (typeof v === "number" && v > 0),
    message:   "requestTimeoutMs must be a positive number or null",
  },
  maxContextDocuments: {
    required:  false,
    type:      "number",
    validator: (v) => v === null || (typeof v === "number" && v > 0 && Number.isInteger(v)),
    message:   "maxContextDocuments must be a positive integer or null",
  },
};

/**
 * @typedef {Object} ValidationResult
 * @property {boolean}  valid
 * @property {string[]} errors  List of validation error messages (empty when valid)
 */

class ConfigValidator {
  /**
   * Validate a configuration object against the CONFIG_SCHEMA.
   *
   * @param {Object} config  The AIConfig object to validate.
   * @returns {ValidationResult}
   */
  validate(config) {
    if (!config || typeof config !== "object") {
      return { valid: false, errors: ["Configuration must be a non-null object"] };
    }

    const errors = [];

    for (const [field, schema] of Object.entries(CONFIG_SCHEMA)) {
      const value = config[field];
      const isMissing = value === undefined || value === null;

      // Required check (only enforced when AI is enabled)
      if (schema.required && config.enabled && isMissing) {
        errors.push(`Missing required config field: "${field}" — ${schema.message}`);
        continue;
      }

      // Type check (skip null/undefined for optional fields)
      if (!isMissing && schema.type !== "any") {
        const actualType = typeof value;
        if (actualType !== schema.type) {
          errors.push(`Config field "${field}": expected ${schema.type}, got ${actualType} — ${schema.message}`);
          continue;
        }
      }

      // Custom validator
      if (!isMissing && schema.validator && !schema.validator(value)) {
        errors.push(`Config field "${field}" failed validation — ${schema.message}`);
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Validate and throw if invalid. Convenience wrapper.
   * @param {Object} config
   * @throws {Error}
   */
  validateOrThrow(config) {
    const result = this.validate(config);
    if (!result.valid) {
      throw new Error(
        `AI Configuration validation failed:\n${result.errors.map(e => `  • ${e}`).join("\n")}`
      );
    }
  }
}

const configValidator = new ConfigValidator();

module.exports = { ConfigValidator, configValidator, CONFIG_SCHEMA };
