/**
 * ai/config/EnvironmentValidator.js
 *
 * Environment Validator.
 *
 * Validates that required environment variables for the AI module are
 * present and have acceptable values. This check runs at startup and
 * prevents the AI module from entering a broken state silently.
 *
 * SECURITY: This module never logs or returns the values of environment
 * variables — only whether they are present and structurally valid.
 */

"use strict";

const { AI_COPILOT_ENVIRONMENT_KEYS } = require("./environment");

/**
 * @typedef {Object} EnvFieldSchema
 * @property {boolean}  required   Required when AI is enabled
 * @property {string[]} [allowedValues]  If set, value must be one of these
 * @property {(v: string) => boolean} [validator]  Custom validation
 * @property {string}   message    Error description (no actual value exposed)
 */

/** @type {Record<string, EnvFieldSchema>} */
const ENV_SCHEMA = {
  [AI_COPILOT_ENVIRONMENT_KEYS.enabled]: {
    required:      false,
    allowedValues: ["true", "false", "1", "0", undefined],
    message:       `${AI_COPILOT_ENVIRONMENT_KEYS.enabled} must be "true" or "false" when set`,
  },
  [AI_COPILOT_ENVIRONMENT_KEYS.provider]: {
    required:  false,          // required only if enabled=true — checked in validateForEnabled()
    validator: (v) => typeof v === "string" && v.trim().length > 0,
    message:   `${AI_COPILOT_ENVIRONMENT_KEYS.provider} must be a non-empty string when set`,
  },
  [AI_COPILOT_ENVIRONMENT_KEYS.apiBaseUrl]: {
    required:  false,
    validator: (v) => {
      try { new URL(v); return true; } catch { return false; }
    },
    message:   `${AI_COPILOT_ENVIRONMENT_KEYS.apiBaseUrl} must be a valid URL when set`,
  },
  [AI_COPILOT_ENVIRONMENT_KEYS.telemetryEnabled]: {
    required:      false,
    allowedValues: ["true", "false", "1", "0", undefined],
    message:       `${AI_COPILOT_ENVIRONMENT_KEYS.telemetryEnabled} must be "true" or "false" when set`,
  },
};

/**
 * @typedef {Object} EnvValidationResult
 * @property {boolean}  valid
 * @property {boolean}  aiEnabled   Whether AI_COPILOT_ENABLED=true in the environment
 * @property {string[]} errors
 * @property {string[]} warnings    Non-fatal notices (e.g., optional vars missing)
 */

class EnvironmentValidator {
  /**
   * Validate AI-related environment variables.
   * NEVER exposes the actual values of the variables in errors or warnings.
   *
   * @returns {EnvValidationResult}
   */
  validate() {
    const errors   = [];
    const warnings = [];
    const env      = process.env;

    const rawEnabled = env[AI_COPILOT_ENVIRONMENT_KEYS.enabled];
    const aiEnabled  = rawEnabled === "true" || rawEnabled === "1";

    for (const [key, schema] of Object.entries(ENV_SCHEMA)) {
      const present = Object.prototype.hasOwnProperty.call(env, key);
      const value   = env[key];

      // allowedValues check (includes undefined as a valid "not set" state)
      if (present && schema.allowedValues) {
        if (!schema.allowedValues.includes(value)) {
          errors.push(`Environment variable ${key}: ${schema.message}`);
          continue;
        }
      }

      // Custom validator (only run if variable is set)
      if (present && value !== undefined && schema.validator) {
        if (!schema.validator(value)) {
          errors.push(`Environment variable ${key}: ${schema.message}`);
        }
      }
    }

    // When AI is enabled, additional required checks
    if (aiEnabled) {
      const providerKey = AI_COPILOT_ENVIRONMENT_KEYS.provider;
      if (!env[providerKey]) {
        errors.push(
          `Environment variable ${providerKey} is required when AI Copilot is enabled`
        );
      }
      const baseUrlKey = AI_COPILOT_ENVIRONMENT_KEYS.apiBaseUrl;
      if (!env[baseUrlKey]) {
        warnings.push(
          `Environment variable ${baseUrlKey} is not set. Provider initialization will fail without it.`
        );
      }
    }

    return {
      valid:     errors.length === 0,
      aiEnabled,
      errors,
      warnings,
    };
  }

  /**
   * Validate and throw on error. Warnings are returned but not thrown.
   * @returns {string[]} warnings
   * @throws {Error}
   */
  validateOrThrow() {
    const result = this.validate();
    if (!result.valid) {
      throw new Error(
        `AI Environment validation failed:\n${result.errors.map(e => `  • ${e}`).join("\n")}`
      );
    }
    return result.warnings;
  }
}

const environmentValidator = new EnvironmentValidator();

module.exports = { EnvironmentValidator, environmentValidator, ENV_SCHEMA };
