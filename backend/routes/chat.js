/**
 * routes/chat.js — AI Conversational Interface Proxy
 *
 * NOTE: This proxy routes to the Python /api/v1/chat endpoint, NOT /api/v1/copilot.
 * PYTHON_AI_URL is the correct base (e.g. https://host/api/v1).
 * COPILOT_AI_URL points to /api/v1/copilot and is used by the copilot.js route only.
 */

const express = require("express");
const axios   = require("axios");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");

// Derive chat URL from PYTHON_AI_URL base — the Python chat router lives at /api/v1/chat
const PYTHON_AI_URL  = process.env.PYTHON_AI_URL  || "http://127.0.0.1:8000/api/v1";
const CHAT_AI_URL    = `${PYTHON_AI_URL}/chat`;

// ── Startup diagnostic — visible in logs immediately on require() ──────────
console.log(`[chat.js] PYTHON_AI_URL  = "${PYTHON_AI_URL}"`);
console.log(`[chat.js] CHAT_AI_URL    = "${CHAT_AI_URL}"`);
console.log(`[chat.js] AI_ENGINE_API_KEY present = ${!!process.env.AI_ENGINE_API_KEY}`);

router.post("/message", authenticateToken, async (req, res) => {
  const targetUrl = `${CHAT_AI_URL}/message`;
  try {
    const { message, sessionId, workspaceContext } = req.body;
    const userId = req.user.userId;
    const instituteId = req.user.instituteName;

    const payload = {
      session_id: sessionId || null,
      message: message,
      context: {
        user_id: userId,
        institute_id: instituteId,
        role: req.user.role || "unknown",
        department: req.user.department || null,
        workspace_state: workspaceContext || null
      }
    };

    console.log(`[chat.js] → POST ${targetUrl} | user=${userId} | institute=${instituteId}`);

    const response = await axios.post(targetUrl, payload, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY },
      timeout: 30000
    });

    console.log(`[chat.js] ← ${response.status} from ${targetUrl}`);
    res.json(response.data);
  } catch (err) {
    const status   = err.response?.status;
    const body     = err.response?.data;
    const isAxios  = !!err.response;
    const isOffline = err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT" || !isAxios;

    console.error(`[chat.js] POST ${targetUrl} FAILED`);
    console.error(`  isAxiosError  : ${isAxios}`);
    console.error(`  httpStatus    : ${status ?? "NO_RESPONSE (network/timeout)"}`);
    console.error(`  responseBody  : ${JSON.stringify(body ?? null)}`);
    console.error(`  message       : ${err.message}`);

    if (isOffline) {
      return res.status(503).json({
        success: false,
        error: "AI Engine is offline. Please start the Python AI backend and try again.",
        code: "AI_ENGINE_OFFLINE"
      });
    }
    if (status === 401) {
      return res.status(401).json({ success: false, error: "Authentication failed with AI Engine." });
    }
    res.status(status || 500).json({
      success: false,
      error: body?.detail || body?.error || "Failed to connect to AI Engine."
    });
  }
});

// SSE streaming endpoint proxy
router.get("/stream", authenticateToken, async (req, res) => {
    try {
        const { message, sessionId } = req.query;
        // In a real implementation, you would pass context here too.
        // For GET requests, complex objects are harder to pass, so typically
        // we'd do a POST to initialize the stream, or pass minimal params.
        
        const payload = {
            session_id: sessionId || null,
            message: message || "Hello",
            context: {
                user_id: req.user.userId,
                institute_id: req.user.instituteName,
                role: req.user.role || "unknown"
            }
        };

        const response = await axios.post(`${CHAT_AI_URL}/stream`, payload, {
            headers: { 
                "x-api-key": process.env.AI_ENGINE_API_KEY,
                "Accept": "text/event-stream"
            },
            responseType: 'stream'
        });

        // Forward headers
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        // Pipe the AI engine's stream directly to the client
        response.data.pipe(res);

    } catch (err) {
        console.error("GET /api/chat/stream error:", err.message);
        res.status(500).end();
    }
});

module.exports = router;
