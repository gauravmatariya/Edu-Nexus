/**
 * routes/chat.js — AI Conversational Interface Proxy
 */

const express = require("express");
const axios   = require("axios");
const router  = express.Router();
const { authenticateToken } = require("../middleware/auth");

const COPILOT_AI_URL = process.env.COPILOT_AI_URL || "http://127.0.0.1:8000/api/v1/chat";

router.post("/message", authenticateToken, async (req, res) => {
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

    const response = await axios.post(`${COPILOT_AI_URL}/message`, payload, {
      headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" },
      timeout: 30000
    });

    res.json(response.data);
  } catch (err) {
    console.error("POST /api/chat/message error:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: "Failed to connect to AI Engine." });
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

        const response = await axios.post(`${COPILOT_AI_URL}/stream`, payload, {
            headers: { 
                "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key",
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
