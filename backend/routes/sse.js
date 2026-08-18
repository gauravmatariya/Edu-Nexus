/**
 * routes/sse.js — Server-Sent Events endpoint.
 *
 * GET /api/sse/events
 *   Establishes a persistent SSE stream for the authenticated user's institute.
 *   Emits:
 *     - module_created
 *     - module_updated
 *     - module_lifecycle_changed
 *     - record_submitted
 *     - record_approved
 *     - record_rejected
 *     - record_workflow_transition
 *     - heartbeat (every 30s)
 *
 * Authentication: JWT via query param `?token=<jwt>` (SSE cannot set headers).
 * Each client is scoped to their instituteName from the JWT payload.
 *
 * Architecture: in-process EventEmitter (sseEmitter singleton).
 * No Redis / external broker needed for Phase 4 single-instance deployment.
 */

const router     = require("express").Router();
const jwt        = require("jsonwebtoken");
const sseEmitter = require("../services/sseEmitter");

const JWT_SECRET = process.env.JWT_SECRET || "";

// All events we relay over SSE
const SSE_EVENTS = [
  "module_created",
  "module_updated",
  "module_deleted",
  "module_lifecycle_changed",
  "bundle_created",
  "bundle_updated",
  "bundle_deleted",
  "record_workflow_transition",
  "record_submitted",
  "record_approved",
  "record_rejected",
  "record_published",
  "record_archived",
  // Step 11: Agent background task events (user-scoped)
  "agent_task_created",
  "agent_task_started",
  "agent_task_progress",
  "agent_task_checkpoint_created",
  "agent_task_paused",
  "agent_task_resumed",
  "agent_task_waiting_input",
  "agent_task_waiting_confirmation",
  "agent_task_cancel_requested",
  "agent_task_cancelled",
  "agent_task_retrying",
  "agent_task_completed",
  "agent_task_failed",
];

/**
 * Send an SSE-formatted message to a client.
 */
function sendSSE(res, eventName, data) {
  try {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
    // Flush immediately (important for SSE)
    if (typeof res.flush === "function") res.flush();
  } catch (_) {
    // Client disconnected — ignore
  }
}

// ── GET /api/sse/events ─────────────────────────────────────────────────────
router.get("/events", (req, res) => {
  // ── Authenticate via query param (SSE cannot set headers) ─────────────────
  const token = req.query.token;
  if (!token) {
    res.status(401).json({ error: "Token required" });
    return;
  }

  let user;
  try {
    user = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  const instituteName = user.instituteName || "";

  // ── Set SSE headers ────────────────────────────────────────────────────────
  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection",    "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // Nginx: disable buffering
  res.flushHeaders();

  // ── Send initial connection event ──────────────────────────────────────────
  sendSSE(res, "connected", {
    message:      "SSE connection established",
    instituteName,
    timestamp:    new Date().toISOString(),
  });

  // ── Heartbeat (prevents proxy timeouts) ───────────────────────────────────
  const heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
      if (typeof res.flush === "function") res.flush();
    } catch (_) {
      clearInterval(heartbeat);
    }
  }, 30_000);

  // ── Event listeners ───────────────────────────────────────────────────────
  const handlers = {};

  for (const eventName of SSE_EVENTS) {
    const handler = (payload) => {
      // Agent task events are scoped by user_id (not institute)
      if (eventName.startsWith("agent_task_")) {
        if (payload.user_id && payload.user_id !== user.userId) return;
        sendSSE(res, eventName, payload);
        return;
      }
      // Institute-scoped events
      if (
        payload.instituteName &&
        instituteName &&
        payload.instituteName !== instituteName &&
        user.role !== "super_admin" &&
        user.role !== "university_admin"
      ) {
        return; // Not for this institute
      }
      sendSSE(res, eventName, payload);
    };
    handlers[eventName] = handler;
    sseEmitter.on(eventName, handler);
  }

  // ── Cleanup on disconnect ──────────────────────────────────────────────────
  req.on("close", () => {
    clearInterval(heartbeat);
    for (const [eventName, handler] of Object.entries(handlers)) {
      sseEmitter.off(eventName, handler);
    }
  });

  req.on("error", () => {
    clearInterval(heartbeat);
    for (const [eventName, handler] of Object.entries(handlers)) {
      sseEmitter.off(eventName, handler);
    }
  });
});

module.exports = router;
