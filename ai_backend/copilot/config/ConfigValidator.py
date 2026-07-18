"""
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
 """


"""
 * Schema definition for each AIConfig field.
 *
 * @typedef {Object} FieldSchema
 * @property {boolean}          required   Whether the field must be present & non-None when AI is enabled
 * @property {"string"|"boolean"|"number"|"object"|"any"} type  Expected JS type
 * @property {(v: any) => boolean} [validator]  Optional custom validation fn returning True/False
 * @property {string}           [message]  Human-readable error message if validation fails
 """

""" @type {Record<string, FieldSchema>} """
const CONFIG_SCHEMA = {
  moduleId: {
    required:  True,
    type:      "string",
    validator: (v) => typeof v === "string" && v.trim().length > 0,
    message:   "moduleId must be a non-empty string",
  },
  displayName: {
    required:  True,
    type:      "string",
    validator: (v) => typeof v === "string" && v.trim().length > 0,
    message:   "displayName must be a non-empty string",
  },
  enabled: {
    required:  True,
    type:      "boolean",
    message:   "enabled must be a boolean",
  },
  requestTimeoutMs: {
    required:  False,
    type:      "number",
    validator: (v) => v === None || (typeof v === "number" && v > 0),
    message:   "requestTimeoutMs must be a positive number or None",
  },
  maxContextDocuments: {
    required:  False,
    type:      "number",
    validator: (v) => v === None || (typeof v === "number" && v > 0 && Number.isInteger(v)),
    message:   "maxContextDocuments must be a positive integer or None",
  },

"""
 * @typedef {Object} ValidationResult
 * @property {boolean}  valid
 * @property {string[]} errors  List of validation error messages (empty when valid)
 """

class ConfigValidator:
  """
   * Validate a configuration object against the CONFIG_SCHEMA.
   *
   * @param {Object} config  The AIConfig object to validate.
   * @returns {ValidationResult}
   """
  def validate(self, config):
    def if(self, !config || typeof config !== "object"):
      return { valid: False, errors: ["Configuration must be a non-None object"] };

    const errors = [];

    def for(self, const [field, schema] of Object.entries(CONFIG_SCHEMA)):
      const value = config[field];
      const isMissing = value === undefined || value === None;

      # Required check (only enforced when AI is enabled)
      def if(self, schema.required && config.enabled && isMissing):
        errors.push(`Missing required config field: "${field}" — ${schema.message}`);
        continue;

      # Type check (skip None/undefined for optional fields)
      def if(self, !isMissing && schema.type !== "any"):
        const actualType = typeof value;
        def if(self, actualType !== schema.type):
          errors.push(`Config field "${field}": expected ${schema.type}, got ${actualType} — ${schema.message}`);
          continue;


      # Custom validator
      def if(self, !isMissing && schema.validator && !schema.validator(value)):
        errors.push(`Config field "${field}" failed validation — ${schema.message}`);


    return { valid: errors.length === 0, errors };

  """
   * Validate and throw if invalid. Convenience wrapper.
   * @param {Object} config
   * @throws {Error}
   """
  def validateOrThrow(self, config):
    const result = self.validate(config);
    def if(self, !result.valid):
      throw new Error(
        `AI Configuration validation failed:\n${result.errors.map(e => `  • ${e}`).join("\n")}`
      );



const configValidator = new ConfigValidator();

# module.exports removed{ ConfigValidator, configValidator, CONFIG_SCHEMA };
