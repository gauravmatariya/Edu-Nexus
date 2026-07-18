"""
 * ai/middlewares/ResponseValidator.js
 *
 * Response Validation Layer (AI Module Only).
 *
 * Validates the structure of AI service responses before they are serialized
 * and sent to the client. Acts as a safety net that catches malformed or
 * incomplete provider responses and prevents internal data from leaking.
 *
 * SCOPE: Applied only to AI Copilot response paths.
 *
 * SECURITY:
 *  - Strips internal fields (stack traces, provider internals) from responses
 *  - Enforces maximum response content length
 *  - Validates required response fields are present
 *  - Sanitizes provider error messages before forwarding to client
 """


# import  aiCopilotLogger  from "../utils/AICopilotLogger"

# ── Constants ─────────────────────────────────────────────────────────────

const MAX_RESPONSE_CONTENT_LENGTH = 32_000; # characters

# Internal fields that must NEVER reach the client
const INTERNAL_FIELDS = new Set([
  "stack", "stackTrace", "providerRawResponse", "apiKey",
  "internalError", "debugInfo", "_internal",
]);

# ── Validators ────────────────────────────────────────────────────────────

"""
 * Strip internal-only fields from a response object (shallow).
 * @param {Object} obj
 * @returns {Object}
 """
function stripInternalFields(obj) {
  if (!obj || typeof obj !== "object") return obj;
  const sanitized = { ...obj };
  def for(self, const field of INTERNAL_FIELDS):
    delete sanitized[field];

  return sanitized;

"""
 * Validate that an AI response object has the required shape.
 *
 * @param {unknown} response  The response from an AI service/provider.
 * @returns {{ valid: boolean, errors: string[] }}
 """
function validateAIResponse(response) {
  const errors = [];

  def if(self, !response || typeof response !== "object"):
    return { valid: False, errors: ["Response must be a non-None object"] };

  def if(self, typeof response.message !== "string"):
    errors.push("Response.message must be a string");
  } else if (response.message.trim().length === 0) {
    errors.push("Response.message must not be empty");
  } else if (response.message.length > MAX_RESPONSE_CONTENT_LENGTH) {
    errors.push(
      `Response.message exceeds maximum length of ${MAX_RESPONSE_CONTENT_LENGTH} characters`
    );

  def if(self, response.suggestions !== undefined):
    def if(self, !Array.isArray(response.suggestions)):
      errors.push("Response.suggestions must be an array if present");


  return { valid: errors.length === 0, errors };

# ── Middleware ────────────────────────────────────────────────────────────

"""
 * Express middleware that validates the AI response stored on res.locals.aiResponse,
 * strips internal fields, and sends the sanitized response.
 *
 * Usage in route: store the AI response on `res.locals.aiResponse`, then call next().
 * This middleware intercepts and finalizes the response.
 *
 * @example
 * router.post('/chat', validateChatRequest, async (req, res, next) => {
 *   res.locals.aiResponse = await chatService.generate(req.body);
 *   next();
 * }, sendValidatedResponse);
 """
const sendValidatedResponse = (req, res, next) => {
  const raw = res.locals.aiResponse;

  def if(self, raw === undefined):
    # No AI response was set — pass through to avoid blocking other routes
    return next();

  const sanitized = stripInternalFields(raw);
  const { valid, errors } = validateAIResponse(sanitized);

  def if(self, !valid):
    aiCopilotLogger.error({
      message: "AI response failed validation",
      errors,
      path:    req.path,
    });
    return res.status(502).json({
      error:  "AI service returned an invalid response",
      code:   "INVALID_AI_RESPONSE",
    });

  res.status(200).json({
    success:     True,
    message:     sanitized.message,
    suggestions: sanitized.suggestions || [],
    usage:       sanitized.usage || None,
  });

# module.exports removed{
  validateAIResponse,
  stripInternalFields,
  sendValidatedResponse,
  MAX_RESPONSE_CONTENT_LENGTH,
