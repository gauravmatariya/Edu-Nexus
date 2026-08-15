/**
 * routes/chat.js — AI Conversational Interface
 *
 * Phase: Agent Runtime Foundation (Step 1)
 *
 * Behavior:
 *   1. Requests are authenticated via authenticateToken middleware (unchanged)
 *   2. POST /message now delegates to AgentRuntime.handleRequest()
 *   3. AgentRuntime returns an AgentResult, which is converted to the
 *      EXACT same response shape the frontend expects (backward-compatible)
 *
 * External API contract: UNCHANGED.
 *   Request:  { message, sessionId?, workspaceContext?, locationContext?, conversationId? }
 *   Response: { message: { content, sources }, session_id, response, _agent }
 *
 * NOTE: The SSE streaming endpoint (/stream) is preserved as-is.
 *       It proxies directly to Python AI backend streaming (future: refactor to AgentRuntime).
 *
 * NOTE: "sessionId" in the request is the older field name.
 *       AgentRuntime internally maps it to "conversationId".
 *       Both are accepted for backward compatibility.
 */

const express             = require("express");
const axios               = require("axios");
const router              = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { AgentRuntime }    = require("../agent/runtime/AgentRuntime");

// ── URL configuration (kept for streaming endpoint) ──────────────────────
const PYTHON_AI_URL  = process.env.PYTHON_AI_URL  || "http://127.0.0.1:8000/api/v1";
const CHAT_AI_URL    = `${PYTHON_AI_URL}/chat`;

// ── Startup diagnostic ────────────────────────────────────────────────────
console.log(`[chat.js] PYTHON_AI_URL       = "${PYTHON_AI_URL}"`);
console.log(`[chat.js] CHAT_AI_URL         = "${CHAT_AI_URL}"`);
console.log(`[chat.js] AI_ENGINE_API_KEY   = ${!!process.env.AI_ENGINE_API_KEY ? "✓ set" : "✗ missing"}`);
console.log(`[chat.js] Agent Runtime       = ENABLED`);

// ── POST /message — Agent Runtime path ───────────────────────────────────
/**
 * POST /api/chat/message
 *
 * Accepts (backward-compatible with existing frontend):
 *   - message           (string, required)
 *   - sessionId         (string, optional — existing field)
 *   - conversationId    (string, optional — new preferred field)
 *   - workspaceContext  (object, optional — existing field)
 *   - locationContext   (object, optional — new field for page/module awareness)
 *
 * Returns (identical shape to original):
 *   { message: { content, sources }, session_id, response, _agent? }
 */
router.post("/message", authenticateToken, async (req, res) => {
  try {
    // Map older "sessionId" field to "conversationId" for AgentRuntime
    // without breaking existing frontend that sends sessionId
    if (req.body.sessionId && !req.body.conversationId) {
      req.body.conversationId = req.body.sessionId;
    }

    // Map workspaceContext → locationContext if frontend sends workspaceContext
    if (req.body.workspaceContext && !req.body.locationContext) {
      req.body.locationContext = req.body.workspaceContext;
    }

    // Delegate to Agent Runtime (NEVER throws)
    const result   = await AgentRuntime.handleRequest(req);

    // Convert to backward-compatible response shape
    const response = result.toBackwardCompatResponse();

    // HTTP status: 200 for success, 503 for provider failure, 401 for auth
    const status =
      result.success ? 200 :
      result.errorCode === "AI_ALL_PROVIDERS_FAILED" ? 503 :
      result.errorCode === "AI_PROVIDER_UNAVAILABLE"  ? 503 :
      result.errorCode === "AUTHENTICATION_REQUIRED"   ? 401 :
      result.errorCode === "PERMISSION_DENIED"         ? 403 :
      500;

    return res.status(status).json(response);

  } catch (err) {
    // Emergency catch — AgentRuntime.handleRequest() should never throw
    console.error("[chat.js] Unexpected error (emergency catch):", err.message);
    return res.status(500).json({
      success: false,
      error:   "An unexpected error occurred. Please try again.",
      code:    "INTERNAL_AGENT_ERROR",
    });
  }
});

// ── GET /stream — SSE Streaming Proxy (preserved as-is) ──────────────────
// NOTE: Future Step will route this through AgentRuntime streaming.
router.get("/stream", authenticateToken, async (req, res) => {
  try {
    const { message, sessionId } = req.query;

    const payload = {
      session_id: sessionId || null,
      message:    message   || "Hello",
      context: {
        user_id:     req.user.userId,
        institute_id: req.user.instituteName,
        role:        req.user.role || "unknown",
      },
    };

    const response = await axios.post(`${CHAT_AI_URL}/stream`, payload, {
      headers: {
        "x-api-key": process.env.AI_ENGINE_API_KEY,
        "Accept":    "text/event-stream",
      },
      responseType: "stream",
    });

    res.setHeader("Content-Type",  "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection",    "keep-alive");

    response.data.pipe(res);

  } catch (err) {
    console.error("[chat.js] GET /stream error:", err.message);
    res.status(500).end();
  }
});

// ── GET /status — Quick runtime status check ──────────────────────────────
router.get("/status", authenticateToken, (req, res) => {
  res.json({
    ...AgentRuntime.getStatus(),
    success: true,
  });
});

module.exports = router;
