/**
 * agent/tasks/AgentTaskManager.js — Central task CRUD + lifecycle service.
 *
 * Step 11: Task Management Service.
 *
 * The single interface for creating, querying, and lifecycle-managing AgentTasks.
 * Used by routes, the orchestrator, and the worker.
 *
 * Security invariants:
 *   - All queries include user_id (ownership isolation)
 *   - Task creation is idempotent (deduplication by idempotency_key)
 *   - Per-user concurrency limit enforced on create
 *   - Budget caps set by server (not by client or LLM)
 *   - Resume always runs full ResumeAuthValidator
 */

"use strict";

const crypto   = require("crypto");
const { randomUUID } = require("crypto");

const AgentTask        = require("../../models/AgentTask");
const AgentTaskEvent   = require("../../models/AgentTaskEvent");
const { AgentTaskStateMachine, TASK_STATES } = require("./AgentTaskStateMachine");
const { CheckpointManager } = require("./CheckpointManager");
const { ResumeAuthValidator } = require("./ResumeAuthValidator");
const { ResultAggregator }   = require("./ResultAggregator");
const { env }   = require("../../config/env");
const logger    = require("../../utils/logger");

class AgentTaskManager {
  // ── Create ──────────────────────────────────────────────────────────────

  /**
   * Create a new long-running agent task.
   * Idempotent: if a task with the same idempotency_key exists and is non-terminal, returns it.
   *
   * @param {object} params
   * @param {string}   params.userId
   * @param {string}   params.instituteId
   * @param {string}   params.goal              — short description (max 500 chars)
   * @param {string}   [params.planId]
   * @param {string}   [params.planVersion]     — SHA-256 of plan fingerprint
   * @param {string}   [params.sessionId]
   * @param {string}   [params.conversationId]
   * @param {string}   [params.requestId]
   * @param {string}   [params.executionMode]   — BACKGROUND | RESUMABLE | INTERACTIVE
   * @param {string}   [params.priority]        — LOW | NORMAL | HIGH (server-managed)
   * @param {number}   [params.totalSteps]
   * @param {object}   [params.batchConfig]
   * @param {boolean}  [params.requiresConfirmation]
   * @param {object}   [params.confirmationState]
   * @param {string[]} [params.requiredPermissions] — list of PERMISSIONS values to recheck on resume
   * @returns {object}  AgentTask document
   */
  static async createTask({
    userId, instituteId, goal, planId, planVersion,
    sessionId, conversationId, requestId,
    executionMode = "BACKGROUND",
    priority      = "NORMAL",
    totalSteps    = 0,
    batchConfig   = {},
    requiresConfirmation  = false,
    confirmationState     = {},
    requiredPermissions   = [],
  }) {
    // ── Idempotency key: hash of userId + goal + planVersion ──────────────
    const keyInput  = `${userId}::${goal}::${planVersion || "v1"}`;
    const idempKey  = crypto.createHash("sha256").update(keyInput).digest("hex").slice(0, 48);

    // ── Check for existing non-terminal task with same key ─────────────────
    const existing = await AgentTask.findOne({ idempotency_key: idempKey }).lean();
    if (existing && !AgentTaskStateMachine.isTerminal(existing.status)) {
      logger.info("[AgentTaskManager] Returning existing task (idempotency)", {
        taskId: existing._id.toString(), userId,
      });
      return existing;
    }

    // ── Per-user concurrency check ─────────────────────────────────────────
    const activeCount = await AgentTask.getActiveCount(userId);
    const maxPerUser  = 1; // One active background task per user (fairness)
    if (activeCount >= maxPerUser) {
      const err = new Error(`You already have ${activeCount} active task(s). Please wait for it to complete or cancel it.`);
      err.code  = "USER_TASK_LIMIT";
      throw err;
    }

    // ── Budget caps (server-managed) ───────────────────────────────────────
    const maxModelCalls = env.AGENT_TASK_MAX_MODEL_CALLS || 100;
    const maxToolCalls  = env.AGENT_TASK_MAX_TOOL_CALLS  || 200;
    const maxRetries    = env.AGENT_TASK_MAX_RETRIES     || 3;

    // ── Expiry: WAITING tasks expire sooner ───────────────────────────────
    const expiryHours   = requiresConfirmation
      ? (env.AGENT_TASK_WAITING_EXPIRY_HOURS || 168)
      : (env.AGENT_TASK_EXPIRY_HOURS         || 2160);
    const expiresAt     = new Date(Date.now() + expiryHours * 60 * 60 * 1000);

    const task = await AgentTask.create({
      user_id:               userId,
      institute_id:          instituteId || "",
      goal:                  goal.slice(0, 500),
      plan_id:               planId     || null,
      plan_version:          planVersion|| null,
      session_id:            sessionId  || null,
      conversation_id:       conversationId || null,
      request_id:            requestId  || null,
      status:                TASK_STATES.CREATED,
      execution_mode:        executionMode,
      priority:              priority,
      total_steps:           totalSteps,
      batch_config:          batchConfig,
      max_model_calls:       maxModelCalls,
      max_tool_calls:        maxToolCalls,
      max_retries:           maxRetries,
      requires_confirmation: requiresConfirmation,
      confirmation_state:    confirmationState || {},
      required_permissions:  requiredPermissions,
      idempotency_key:       idempKey,
      expires_at:            expiresAt,
    });

    // ── Transition to QUEUED ───────────────────────────────────────────────
    await AgentTaskStateMachine.transition(
      task._id.toString(), TASK_STATES.CREATED, TASK_STATES.QUEUED,
      {}, { userId, reason: "task_created" }
    );

    // ── Append creation event ──────────────────────────────────────────────
    AgentTaskEvent.append(task._id.toString(), userId, "TASK_CREATED", {
      goal:          task.goal,
      executionMode,
      priority,
    }).catch(() => {});

    logger.info("[AgentTaskManager] Task created", {
      taskId: task._id.toString(), userId, executionMode, priority,
    });

    return task;
  }

  // ── Read ────────────────────────────────────────────────────────────────

  /**
   * Get task with ownership check.
   */
  static async getTask(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    return task;
  }

  /**
   * Get compact progress payload (safe for API response).
   */
  static async getTaskSummary(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) return null;

    return {
      task_id:        task._id.toString(),
      goal:           task.goal,
      status:         task.status,
      execution_mode: task.execution_mode,
      priority:       task.priority,
      progress:       ResultAggregator.buildProgressPayload(task.toObject()),
      result_summary: task.result_summary,
      warnings:       task.warnings,
      failure_reason: task.failure_reason,
      created_at:     task.created_at,
      started_at:     task.started_at,
      completed_at:   task.completed_at,
      requires_input: task.requires_input,
      pending_question: task.requires_input ? {
        question_id:     task.pending_question?.question_id,
        question:        task.pending_question?.question,
        expected_format: task.pending_question?.expected_format,
        choices:         task.pending_question?.choices,
        expires_at:      task.pending_question?.expires_at,
      } : null,
      requires_confirmation: task.requires_confirmation && !task.confirmation_state?.is_valid,
    };
  }

  /**
   * List tasks for a user (paginated).
   */
  static async listUserTasks(userId, { status, limit = 20, skip = 0 } = {}) {
    const query = { user_id: userId };
    if (status) query.status = status;

    return AgentTask.find(query)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(Math.min(limit, 100))
      .select("_id goal status execution_mode priority progress result_summary failure_reason created_at started_at completed_at requires_input requires_confirmation")
      .lean();
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────

  /**
   * Pause a task.
   */
  static async pauseTask(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    if (!AgentTaskStateMachine.canTransition(task.status, TASK_STATES.PAUSING)) {
      throw Object.assign(
        new Error(`Cannot pause task in status ${task.status}`),
        { code: "INVALID_STATE" }
      );
    }

    // Signal PAUSING — worker detects cooperatively
    await AgentTaskStateMachine.transition(
      taskId, task.status, TASK_STATES.PAUSING, {}, { userId, reason: "user_pause" }
    );
    return { task_id: taskId, status: TASK_STATES.PAUSING, message: "Task will pause at the next checkpoint" };
  }

  /**
   * Resume a PAUSED task — runs full auth recheck first.
   */
  static async resumeTask(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    const validStatuses = [TASK_STATES.PAUSED, TASK_STATES.WORKER_LOST, TASK_STATES.CONFLICT_DETECTED];
    if (!validStatuses.includes(task.status)) {
      throw Object.assign(
        new Error(`Cannot resume task in status ${task.status}`),
        { code: "INVALID_STATE" }
      );
    }

    // Full auth recheck before re-queuing
    const authResult = await ResumeAuthValidator.validate(task.toObject());
    if (!authResult.ok) {
      throw Object.assign(new Error(authResult.reason), { code: authResult.code });
    }

    await AgentTaskStateMachine.transition(
      taskId, task.status, TASK_STATES.RESUMING, {}, { userId, reason: "user_resume" }
    );
    // Worker picks it up via poll
    await AgentTaskStateMachine.transition(
      taskId, TASK_STATES.RESUMING, TASK_STATES.QUEUED, {}, { userId }
    );

    return { task_id: taskId, status: TASK_STATES.QUEUED, message: "Task queued for resumption" };
  }

  /**
   * Cancel a task.
   */
  static async cancelTask(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    if (AgentTaskStateMachine.isTerminal(task.status)) {
      throw Object.assign(new Error("Task is already in a terminal state"), { code: "INVALID_STATE" });
    }

    // For RUNNING tasks, request cooperative cancellation
    const targetState = task.status === TASK_STATES.RUNNING
      ? TASK_STATES.CANCEL_REQUESTED
      : TASK_STATES.CANCELLED;

    await AgentTaskStateMachine.transitionIfValid(
      taskId, task.status, targetState, {}, { userId, reason: "user_cancel" }
    );

    return { task_id: taskId, status: targetState };
  }

  /**
   * Submit a response to a WAITING_FOR_INPUT question.
   */
  static async respondToInput(taskId, userId, questionId, response) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    if (task.status !== TASK_STATES.WAITING_FOR_INPUT) {
      throw Object.assign(new Error("Task is not waiting for input"), { code: "INVALID_STATE" });
    }

    const pq = task.pending_question;
    if (!pq || pq.question_id !== questionId) {
      throw Object.assign(new Error("Invalid or expired question ID"), { code: "INVALID_QUESTION" });
    }

    if (pq.expires_at && new Date(pq.expires_at) < new Date()) {
      throw Object.assign(new Error("Question has expired"), { code: "QUESTION_EXPIRED" });
    }

    // Validate response against choices if applicable
    if (pq.expected_format === "choice" && pq.choices?.length > 0) {
      if (!pq.choices.includes(response)) {
        throw Object.assign(
          new Error(`Invalid choice. Valid options: ${pq.choices.join(", ")}`),
          { code: "INVALID_CHOICE" }
        );
      }
    }

    await AgentTask.updateOne(
      { _id: taskId },
      {
        $set: {
          requires_input:              false,
          "pending_question.answered_at": new Date(),
          "pending_question.answer":      String(response).slice(0, 2000),
        },
      }
    );

    // Re-queue the task
    await AgentTaskStateMachine.transition(
      taskId, TASK_STATES.WAITING_FOR_INPUT, TASK_STATES.QUEUED,
      {}, { userId, reason: "user_input_received" }
    );

    AgentTaskEvent.append(taskId, userId, "TASK_INPUT_RECEIVED", {
      question_id: questionId,
      answer_length: String(response).length,
    }).catch(() => {});

    return { task_id: taskId, status: TASK_STATES.QUEUED };
  }

  /**
   * Confirm a WAITING_FOR_CONFIRMATION action.
   */
  static async confirmAction(taskId, userId, confirmationId, approved) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    const validStatuses = [TASK_STATES.WAITING_FOR_CONFIRMATION, TASK_STATES.PAUSED];
    if (!validStatuses.includes(task.status)) {
      throw Object.assign(new Error("Task is not awaiting confirmation"), { code: "INVALID_STATE" });
    }

    const conf = task.confirmation_state;
    if (!conf || conf.confirmation_id !== confirmationId) {
      throw Object.assign(new Error("Invalid or mismatched confirmation ID"), { code: "INVALID_CONFIRMATION" });
    }

    if (conf.expires_at && new Date(conf.expires_at) < new Date()) {
      throw Object.assign(new Error("Confirmation has expired"), { code: "CONFIRMATION_EXPIRED" });
    }

    if (!approved) {
      // User rejected — cancel the task
      await AgentTaskStateMachine.transitionIfValid(
        taskId, task.status, TASK_STATES.CANCELLED,
        { failure_reason: "User declined confirmation" },
        { userId, reason: "user_declined" }
      );
      return { task_id: taskId, status: TASK_STATES.CANCELLED };
    }

    // Mark confirmation valid and re-queue
    await AgentTask.updateOne(
      { _id: taskId },
      {
        $set: {
          "confirmation_state.is_valid":     true,
          "confirmation_state.confirmed_at": new Date(),
          "confirmation_state.confirmed_by": userId,
        },
      }
    );

    await AgentTaskStateMachine.transition(
      taskId, task.status, TASK_STATES.QUEUED,
      {}, { userId, reason: "user_confirmed" }
    );

    AgentTaskEvent.append(taskId, userId, "TASK_CONFIRMED", {
      confirmation_id: confirmationId,
    }).catch(() => {});

    return { task_id: taskId, status: TASK_STATES.QUEUED };
  }

  /**
   * Retry a failed/partially-completed task from its last checkpoint.
   */
  static async retryTask(taskId, userId) {
    const task = await AgentTask.findOwned(taskId, userId);
    if (!task) throw Object.assign(new Error("Task not found"), { code: "NOT_FOUND" });

    const retryableStatuses = [TASK_STATES.FAILED, TASK_STATES.PARTIALLY_COMPLETED, TASK_STATES.WORKER_LOST];
    if (!retryableStatuses.includes(task.status)) {
      throw Object.assign(
        new Error(`Cannot retry task in status ${task.status}`),
        { code: "INVALID_STATE" }
      );
    }

    if (task.retry_count >= task.max_retries) {
      throw Object.assign(new Error("Maximum retries exceeded"), { code: "MAX_RETRIES" });
    }

    // Auth recheck before retry
    const authResult = await ResumeAuthValidator.validate(task.toObject());
    if (!authResult.ok) {
      throw Object.assign(new Error(authResult.reason), { code: authResult.code });
    }

    await AgentTask.updateOne(
      { _id: taskId },
      { $set: { failure_reason: null }, $inc: { retry_count: 1 } }
    );

    await AgentTaskStateMachine.transitionIfValid(
      taskId, task.status, TASK_STATES.RESUMING, {}, { userId, reason: "user_retry" }
    );
    await AgentTaskStateMachine.transitionIfValid(
      taskId, TASK_STATES.RESUMING, TASK_STATES.QUEUED, {}, { userId }
    );

    AgentTaskEvent.append(taskId, userId, "TASK_RETRYING", {
      retry_count: task.retry_count + 1,
    }).catch(() => {});

    return { task_id: taskId, status: TASK_STATES.QUEUED };
  }

  /**
   * Observability stats for admin endpoints.
   */
  static async getObservabilityStats() {
    const [active, queued, paused, failed, waiting] = await Promise.all([
      AgentTask.countDocuments({ status: "RUNNING" }),
      AgentTask.countDocuments({ status: "QUEUED" }),
      AgentTask.countDocuments({ status: "PAUSED" }),
      AgentTask.countDocuments({ status: "FAILED" }),
      AgentTask.countDocuments({ status: { $in: ["WAITING_FOR_INPUT", "WAITING_FOR_CONFIRMATION"] } }),
    ]);
    return { active, queued, paused, failed, waiting };
  }
}

module.exports = { AgentTaskManager };
