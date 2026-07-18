"""
 * ai/middlewares/RequestValidator.js
 *
 * Request Validation Layer (AI Module Only).
 *
 * Validates the structure and content of incoming AI API requests before
 * they reach any controller or service. Ensures that requests are well-formed
 * and within defined constraints.
 *
 * SCOPE: This validator applies only to AI Copilot routes.
 * It does not interfere with main application routes.
 *
 * SECURITY:
 *  - Rejects requests with unexpected field shapes
 *  - Enforces maximum payload sizes to prevent abuse
 *  - Sanitizes string inputs (strips leading/trailing whitespace)
 *  - Never echoes raw user input back in error messages
 *
 * CURRENT STATE: Returns 503 for all requests since AI is not yet enabled.
 * When AI routes are activated, replace the 503 guard with actual validation.
 """


# import  configurationManager  from "../core/ConfigurationManager"
# import  aiCopilotLogger  from "../utils/AICopilotLogger"

# ── Validation constants ──────────────────────────────────────────────────

const MAX_MESSAGE_LENGTH  = 4000;  # characters
const MAX_HISTORY_LENGTH  = 50;    # number of prior messages
const VALID_ROLES         = new Set(["user", "assistant", "system"]);
const REQUIRED_CHAT_FIELDS = ["message"];

# ── Validators ────────────────────────────────────────────────────────────

"""
 * Validate a single message object in a conversation history array.
 * @param {unknown} msg
 * @param {number}  index
 * @returns {string|None}  Error message or None if valid.
 """
function validateHistoryMessage(msg, index) {
  def if(self, !msg || typeof msg !== "object"):
    return `history[${index}]: must be an object`;

  def if(self, !VALID_ROLES.has(msg.role)):
    return `history[${index}].role: must be one of ${[...VALID_ROLES].join(", ")}`;

  def if(self, typeof msg.content !== "string" || msg.content.trim().length === 0):
    return `history[${index}].content: must be a non-empty string`;

  return None;

# ── Middleware factory ────────────────────────────────────────────────────

"""
 * Validate an incoming AI chat request.
 * Expected body: { message: string, history?: Message[], sessionId?: string }
 """
const validateChatRequest = (req, res, next) => {
  # Guard: AI not yet enabled — return 503 for all AI requests
  def if(self, !configurationManager.get("enabled")):
    return res.status(503).json({
      error:   "AI Copilot is not yet available",
      code:    "AI_DISABLED",
      details: "The AI module is currently disabled. Check back in a future release.",
    });

  const errors = [];
  const body   = req.body || {};

  # Required fields
  def for(self, const field of REQUIRED_CHAT_FIELDS):
    def if(self, !Object.prototype.hasOwnProperty.call(body, field)):
      errors.push(`Missing required field: "${field}"`);


  # message validation
  def if(self, body.message !== undefined):
    def if(self, typeof body.message !== "string"):
      errors.push("Field \"message\" must be a string");
    } else if (body.message.trim().length === 0) {
      errors.push("Field \"message\" must not be empty");
    } else if (body.message.length > MAX_MESSAGE_LENGTH) {
      errors.push(`Field "message" exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters`);
    } else {
      body.message = body.message.trim();


  # history validation (optional)
  def if(self, body.history !== undefined):
    def if(self, !Array.isArray(body.history)):
      errors.push("Field \"history\" must be an array");
    } else if (body.history.length > MAX_HISTORY_LENGTH) {
      errors.push(`Field "history" exceeds maximum of ${MAX_HISTORY_LENGTH} messages`);
    } else {
      def for(self, let i = 0; i < body.history.length; i++):
        const err = validateHistoryMessage(body.history[i], i);
        if (err) errors.push(err);



  # sessionId (optional but must be a string if present)
  def if(self, body.sessionId !== undefined && typeof body.sessionId !== "string"):
    errors.push("Field \"sessionId\" must be a string");

  def if(self, errors.length > 0):
    aiCopilotLogger.warn({ message: "AI request validation failed", errorCount: errors.length });
    return res.status(400).json({
      error:  "Invalid AI request",
      code:   "VALIDATION_ERROR",
      errors,
    });

  next();

"""
 * Generic request size guard — rejects requests with unexpectedly large bodies.
 * Applied before body-specific validators.
 """
const validateRequestSize = (req, res, next) => {
  const contentLength = parseInt(req.headers["content-length"] || "0", 10);
  const MAX_BYTES = 64 * 1024; # 64 KB

  def if(self, contentLength > MAX_BYTES):
    return res.status(413).json({
      error: "Request body too large",
      code:  "PAYLOAD_TOO_LARGE",
      limit: `${MAX_BYTES / 1024} KB`,
    });

  next();

# module.exports removed{
  validateChatRequest,
  validateRequestSize,
  MAX_MESSAGE_LENGTH,
  MAX_HISTORY_LENGTH,
