/**
 * routes/agentTasks.js — REST API for long-running agent task management.
 *
 * Step 11: Agent Task API.
 *
 * All endpoints require JWT authentication.
 * All endpoints enforce task ownership (user_id match).
 * All write operations re-validate current permissions at the service layer.
 *
 * Routes:
 *   GET    /api/agent-tasks              — list user's tasks
 *   POST   /api/agent-tasks              — create new background task
 *   GET    /api/agent-tasks/stats        — observability stats (admin only)
 *   GET    /api/agent-tasks/:id          — get task status + progress
 *   GET    /api/agent-tasks/:id/summary  — compact summary (polling-safe)
 *   POST   /api/agent-tasks/:id/pause    — pause
 *   POST   /api/agent-tasks/:id/resume   — resume (full auth recheck)
 *   POST   /api/agent-tasks/:id/cancel   — cancel
 *   POST   /api/agent-tasks/:id/respond  — respond to WAITING_FOR_INPUT
 *   POST   /api/agent-tasks/:id/confirm  — confirm WAITING_FOR_CONFIRMATION
 *   POST   /api/agent-tasks/:id/retry    — retry from checkpoint
 *   GET    /api/agent-tasks/:id/events   — task event log (paginated)
 */

"use strict";

const express = require("express");
const router  = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { AgentTaskManager } = require("../agent/tasks/AgentTaskManager");
const AgentTaskEvent       = require("../models/AgentTaskEvent");
const logger               = require("../utils/logger");

// ── Helpers ───────────────────────────────────────────────────────────────

function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, ...data });
}

function err(res, message, status = 400, code = null) {
  return res.status(status).json({ success: false, error: message, ...(code ? { code } : {}) });
}

function handleError(res, error) {
  const code = error.code;
  if (code === "NOT_FOUND")         return err(res, error.message, 404, code);
  if (code === "INVALID_STATE")     return err(res, error.message, 409, code);
  if (code === "USER_TASK_LIMIT")   return err(res, error.message, 429, code);
  if (code === "PERMISSION_REVOKED" || code === "USER_INACTIVE") return err(res, error.message, 403, code);
  if (code === "MAX_RETRIES")       return err(res, error.message, 409, code);
  if (code === "INVALID_QUESTION" || code === "QUESTION_EXPIRED") return err(res, error.message, 410, code);
  if (code === "INVALID_CONFIRMATION" || code === "CONFIRMATION_EXPIRED") return err(res, error.message, 410, code);
  logger.warn("[agentTasks] Unhandled error", { error: error.message, code: error.code });
  return err(res, "An unexpected error occurred", 500);
}

// ── GET /api/agent-tasks ──────────────────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { status, limit = 20, skip = 0 } = req.query;
    const userId = req.user.userId;

    const tasks = await AgentTaskManager.listUserTasks(userId, {
      status: status || undefined,
      limit:  parseInt(limit, 10) || 20,
      skip:   parseInt(skip, 10)  || 0,
    });

    return ok(res, { tasks, count: tasks.length });
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks ─────────────────────────────────────────────────
router.post("/", authenticateToken, async (req, res) => {
  try {
    const userId      = req.user.userId;
    const instituteId = req.user.instituteName || "";

    const {
      goal,
      plan_id,
      plan_version,
      session_id,
      conversation_id,
      request_id,
      execution_mode,
      total_steps,
      batch_config,
      requires_confirmation,
      required_permissions,
    } = req.body;

    if (!goal || typeof goal !== "string" || goal.trim().length === 0) {
      return err(res, "goal is required and must be a non-empty string", 400);
    }

    // NOTE: priority and budget caps are NOT accepted from client body — server-managed
    const task = await AgentTaskManager.createTask({
      userId,
      instituteId,
      goal:                  goal.trim().slice(0, 500),
      planId:                plan_id         || null,
      planVersion:           plan_version    || null,
      sessionId:             session_id      || null,
      conversationId:        conversation_id || null,
      requestId:             request_id      || null,
      executionMode:         execution_mode  || "BACKGROUND",
      totalSteps:            parseInt(total_steps, 10) || 0,
      batchConfig:           batch_config    || {},
      requiresConfirmation:  Boolean(requires_confirmation),
      requiredPermissions:   Array.isArray(required_permissions) ? required_permissions : [],
    });

    return ok(res, {
      task_id:        task._id.toString(),
      status:         task.status,
      execution_mode: task.execution_mode,
      message:        "Task created and queued for background execution",
    }, 201);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── GET /api/agent-tasks/stats (admin only) ────────────────────────────────
router.get("/stats",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin"),
  async (req, res) => {
    try {
      const stats = await AgentTaskManager.getObservabilityStats();
      return ok(res, { stats });
    } catch (error) {
      return handleError(res, error);
    }
  }
);

// ── GET /api/agent-tasks/:id ──────────────────────────────────────────────
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const task = await AgentTaskManager.getTask(req.params.id, req.user.userId);
    if (!task) return err(res, "Task not found", 404, "NOT_FOUND");
    return ok(res, { task: task.toObject ? task.toObject() : task });
  } catch (error) {
    return handleError(res, error);
  }
});

// ── GET /api/agent-tasks/:id/summary ─────────────────────────────────────
router.get("/:id/summary", authenticateToken, async (req, res) => {
  try {
    const summary = await AgentTaskManager.getTaskSummary(req.params.id, req.user.userId);
    if (!summary) return err(res, "Task not found", 404, "NOT_FOUND");
    return ok(res, { summary });
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/pause ──────────────────────────────────────
router.post("/:id/pause", authenticateToken, async (req, res) => {
  try {
    const result = await AgentTaskManager.pauseTask(req.params.id, req.user.userId);
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/resume ─────────────────────────────────────
router.post("/:id/resume", authenticateToken, async (req, res) => {
  try {
    const result = await AgentTaskManager.resumeTask(req.params.id, req.user.userId);
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/cancel ─────────────────────────────────────
router.post("/:id/cancel", authenticateToken, async (req, res) => {
  try {
    const result = await AgentTaskManager.cancelTask(req.params.id, req.user.userId);
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/respond ────────────────────────────────────
router.post("/:id/respond", authenticateToken, async (req, res) => {
  try {
    const { question_id, response } = req.body;
    if (!question_id || response === undefined || response === null) {
      return err(res, "question_id and response are required", 400);
    }
    const result = await AgentTaskManager.respondToInput(
      req.params.id, req.user.userId, question_id, String(response)
    );
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/confirm ────────────────────────────────────
router.post("/:id/confirm", authenticateToken, async (req, res) => {
  try {
    const { confirmation_id, approved } = req.body;
    if (!confirmation_id || approved === undefined) {
      return err(res, "confirmation_id and approved (boolean) are required", 400);
    }
    const result = await AgentTaskManager.confirmAction(
      req.params.id, req.user.userId, confirmation_id, Boolean(approved)
    );
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── POST /api/agent-tasks/:id/retry ──────────────────────────────────────
router.post("/:id/retry", authenticateToken, async (req, res) => {
  try {
    const result = await AgentTaskManager.retryTask(req.params.id, req.user.userId);
    return ok(res, result);
  } catch (error) {
    return handleError(res, error);
  }
});

// ── GET /api/agent-tasks/:id/events ──────────────────────────────────────
router.get("/:id/events", authenticateToken, async (req, res) => {
  try {
    const userId  = req.user.userId;
    const { limit = 50, skip = 0 } = req.query;

    // Ownership check: only fetch events where user_id matches
    const events = await AgentTaskEvent.getTaskEvents(
      req.params.id, userId,
      parseInt(limit, 10) || 50,
      parseInt(skip, 10)  || 0
    );

    return ok(res, { events, count: events.length });
  } catch (error) {
    return handleError(res, error);
  }
});

module.exports = router;
