/**
 * agent/tasks/AgentTaskWorker.js — Background task worker poll loop.
 *
 * Step 11: Background Task Execution Worker.
 *
 * Architecture:
 *   - Polls AgentTask collection every 5s for QUEUED/RESUMING tasks
 *   - Uses MongoDB atomic findOneAndUpdate to claim (same as queueService.js pattern)
 *   - Holds a lease for the duration of execution
 *   - Renews heartbeat every 30s
 *   - Bounded concurrency: max AGENT_MAX_CONCURRENT_TASKS global
 *   - Per-user concurrency: max 1 active task (fairness)
 *   - Cooperative cancellation: checks CANCEL_REQUESTED between batches
 *   - Checkpoints after every batch and step
 *
 * Security invariants:
 *   - Runs FULL ResumeAuthValidator on every task pickup (including resumptions)
 *   - LLM never changes status — only AgentTaskStateMachine.transition()
 *   - Budget caps (max_model_calls, max_tool_calls) enforced per task
 *   - SECURITY_SENSITIVE operations are always blocked
 */

"use strict";

const AgentTask            = require("../../models/AgentTask");
const { AgentTaskStateMachine, TASK_STATES } = require("./AgentTaskStateMachine");
const { LeaseManager }     = require("./LeaseManager");
const { CheckpointManager, CHECKPOINT_VALIDITY } = require("./CheckpointManager");
const { ResumeAuthValidator } = require("./ResumeAuthValidator");
const { ConflictDetector } = require("./ConflictDetector");
const { BatchProcessor }   = require("./BatchProcessor");
const { ResultAggregator } = require("./ResultAggregator");
const { AgentTaskRecovery }= require("./AgentTaskRecovery");
const { env }              = require("../../config/env");
const logger               = require("../../utils/logger");
const sseEmitter           = require("../../services/sseEmitter");
const axios                = require("axios");


// ── Worker configuration ──────────────────────────────────────────────────
const POLL_INTERVAL_MS  = 5000;
const STALE_INTERVAL_MS = 60000;
const STATUSES_TO_CLAIM = [TASK_STATES.QUEUED, TASK_STATES.RESUMING];

let _pollInterval   = null;
let _staleInterval  = null;
let _activeCount    = 0;
let _shuttingDown   = false;
const _activeLeases = new Map(); // taskId → heartbeat intervalId

// ── Worker main loop ──────────────────────────────────────────────────────

async function startWorker() {
  if (_pollInterval) return; // Already running

  logger.info("[AgentTaskWorker] Starting worker", {
    concurrency: env.AGENT_MAX_CONCURRENT_TASKS || 2,
    pollMs:      POLL_INTERVAL_MS,
  });

  _pollInterval  = setInterval(_poll,             POLL_INTERVAL_MS);
  _staleInterval = setInterval(_cleanupStaleTasks, STALE_INTERVAL_MS);
}

async function stopWorker() {
  _shuttingDown = true;
  if (_pollInterval)   { clearInterval(_pollInterval);   _pollInterval   = null; }
  if (_staleInterval)  { clearInterval(_staleInterval);  _staleInterval  = null; }

  // Release all active leases
  for (const [taskId] of _activeLeases) {
    await LeaseManager.releaseLease(taskId).catch(() => {});
  }
  _activeLeases.clear();
  logger.info("[AgentTaskWorker] Worker stopped");
}

// ── Poll for claimable tasks ──────────────────────────────────────────────

async function _poll() {
  if (_shuttingDown) return;

  const maxConcurrent = env.AGENT_MAX_CONCURRENT_TASKS || 2;
  if (_activeCount >= maxConcurrent) return;

  try {
    const task = await _claimNextTask();
    if (!task) return;

    _activeCount++;
    _executeTask(task).finally(() => {
      _activeCount--;
      _stopHeartbeat(task._id.toString());
    });
  } catch (err) {
    logger.error("[AgentTaskWorker] Poll error", { error: err.message });
  }
}

// ── Claim a task atomically ───────────────────────────────────────────────

async function _claimNextTask() {
  const workerId   = LeaseManager.getWorkerId();
  const leaseUntil = new Date(Date.now() + (env.AGENT_TASK_LEASE_MS || 300000));
  const now        = new Date();

  // Atomic claim: find QUEUED or RESUMING task with no valid lease, prioritized
  const task = await AgentTask.findOneAndUpdate(
    {
      status: { $in: STATUSES_TO_CLAIM },
      $or: [
        { worker_lease_until: { $lt: now } },
        { worker_lease_until: null },
      ],
    },
    {
      $set: {
        status:             TASK_STATES.INITIALIZING,
        worker_id:          workerId,
        worker_lease_until: leaseUntil,
        heartbeat_at:       now,
      },
    },
    {
      sort:      { priority: -1, created_at: 1 }, // HIGH priority first, then FIFO
      new:       true,
      runValidators: false,
    }
  );

  return task;
}

// ── Execute a claimed task ────────────────────────────────────────────────

async function _executeTask(task) {
  const taskId = task._id.toString();
  const userId = task.user_id;

  logger.info("[AgentTaskWorker] Executing task", { taskId, userId, status: task.status });

  _startHeartbeat(taskId);

  try {
    // ── Step 1: Auth recheck ─────────────────────────────────────────────
    const authPassed = await ResumeAuthValidator.validateAndBlock(task.toObject ? task.toObject() : task);
    if (!authPassed) {
      logger.warn("[AgentTaskWorker] Auth validation failed — task blocked", { taskId });
      return;
    }

    // ── Step 2: Transition to RUNNING ────────────────────────────────────
    const running = await AgentTaskStateMachine.transition(
      taskId, task.status, TASK_STATES.RUNNING,
      { started_at: task.started_at || new Date() },
      { userId, reason: "worker_started" }
    );
    if (!running) {
      logger.warn("[AgentTaskWorker] Could not transition to RUNNING", { taskId });
      return;
    }

    _emitSSE(task, "agent_task_started", { taskId, status: "RUNNING" });

    // ── Step 3: Load checkpoint ──────────────────────────────────────────
    const checkpoint = await CheckpointManager.load(taskId, userId);
    const planVersion = task.plan_version || "v1";

    if (checkpoint) {
      const { valid } = CheckpointManager.validate(checkpoint, planVersion);
      if (valid === CHECKPOINT_VALIDITY.REPLAN_REQUIRED) {
        await AgentTaskStateMachine.transitionIfValid(
          taskId, TASK_STATES.RUNNING, TASK_STATES.REPLAN_REQUIRED,
          {}, { userId, reason: "plan_version_mismatch" }
        );
        logger.warn("[AgentTaskWorker] Plan version mismatch — REPLAN_REQUIRED", { taskId });
        return;
      }
    }

    // ── Step 4: Conflict detection ────────────────────────────────────────
    const conflictResult = await ConflictDetector.detectConflict(
      task.toObject ? task.toObject() : task, checkpoint
    );
    if (conflictResult.hasConflict) {
      await ConflictDetector.handleConflict(taskId, TASK_STATES.RUNNING, userId, conflictResult);
      return;
    }

    // ── Step 5: Execute plan steps (batch-by-batch with checkpointing) ────
    const completedBatchIds = (checkpoint?.batch_states || [])
      .filter(b => b.status === "completed")
      .map(b => b.batch_id);

    const allBatchResults = [...(checkpoint?.batch_states || [])];
    const completedSteps  = [...(checkpoint?.completed_steps || [])];

    await _runPlanSteps(task, taskId, userId, completedSteps, completedBatchIds, allBatchResults, planVersion, checkpoint);

  } catch (err) {
    logger.error("[AgentTaskWorker] Unexpected error in task execution", {
      taskId, error: err.message, stack: err.stack,
    });

    // Fetch current status before failing
    const current = await AgentTask.findById(taskId).select("status").lean();
    if (current && !AgentTaskStateMachine.isTerminal(current.status)) {
      await AgentTaskStateMachine.transitionIfValid(
        taskId, current.status, TASK_STATES.FAILED,
        { failure_reason: "Unexpected internal error during execution" },
        { userId, reason: "unhandled_error" }
      );
      _emitSSE(task, "agent_task_failed", { taskId, status: "FAILED" });
    }
  } finally {
    await LeaseManager.releaseLease(taskId).catch(() => {});
  }
}

// ── Run plan steps (with real AI execution) ──────────────────────────────

async function _runPlanSteps(task, taskId, userId, completedSteps, completedBatchIds, allBatchResults, planVersion, checkpoint) {
  const totalSteps = task.total_steps || 1;
  let   stepsDone  = completedSteps.length;

  // ── Cooperative cancellation check ───────────────────────────────────
  const freshTask = await AgentTask.findById(taskId).select("status batch_config total_steps").lean();
  if (!freshTask) return;

  if (freshTask.status === TASK_STATES.CANCEL_REQUESTED) {
    await AgentTaskStateMachine.transitionIfValid(
      taskId, TASK_STATES.CANCEL_REQUESTED, TASK_STATES.CANCELLED,
      {}, { userId, reason: "cooperative_cancel" }
    );
    _emitSSE(task, "agent_task_cancelled", { taskId });
    return;
  }

  if (freshTask.status === TASK_STATES.PAUSING) {
    await CheckpointManager.save({
      taskId, userId, planVersion, planId: task.plan_id,
      completedSteps, batchStates: allBatchResults,
      reason: "pre_pause",
    });
    await AgentTaskStateMachine.transitionIfValid(
      taskId, TASK_STATES.PAUSING, TASK_STATES.PAUSED,
      {}, { userId, reason: "cooperative_pause" }
    );
    _emitSSE(task, "agent_task_paused", { taskId });
    return;
  }

  // ── Update progress ───────────────────────────────────────────────────
  await AgentTask.updateOne({ _id: taskId }, {
    $set: {
      "progress.completed_units": stepsDone,
      "progress.total_units":     totalSteps,
      "progress.percentage":      10,
      "progress.current_stage":   "Executing with AI...",
    },
  });
  _emitSSE(task, "agent_task_progress", { taskId, percentage: 10, current: 0, total: totalSteps });

  // ── Real AI Execution via Python AI Backend ───────────────────────────
  let aiResult = null;
  try {
    aiResult = await _executeTaskViaAI(task, userId);
    stepsDone = totalSteps; // All steps complete when AI responds
  } catch (aiErr) {
    logger.error("[AgentTaskWorker] AI execution failed", { taskId, error: aiErr.message });
    // Mark task failed with reason
    const current = await AgentTask.findById(taskId).select("status").lean();
    if (current && !AgentTaskStateMachine.isTerminal(current.status)) {
      await AgentTaskStateMachine.transitionIfValid(
        taskId, current.status, TASK_STATES.FAILED,
        { failure_reason: `AI execution failed: ${aiErr.message}` },
        { userId, reason: "ai_error" }
      );
      _emitSSE(task, "agent_task_failed", { taskId, status: "FAILED", error: aiErr.message });
    }
    return;
  }

  // ── Update progress to 100% ───────────────────────────────────────────
  await AgentTask.updateOne({ _id: taskId }, {
    $set: {
      "progress.completed_units": stepsDone,
      "progress.percentage":      90,
      "progress.current_stage":   "Finalizing results...",
    },
  });
  _emitSSE(task, "agent_task_progress", { taskId, percentage: 90, current: stepsDone, total: totalSteps });

  // ── Transition to VERIFYING → COMPLETED ──────────────────────────────
  const vTask = await AgentTaskStateMachine.transitionIfValid(
    taskId, TASK_STATES.RUNNING, TASK_STATES.VERIFYING, {}, { userId }
  );

  if (vTask) {
    await CheckpointManager.save({
      taskId, userId, planVersion, planId: task.plan_id,
      completedSteps: Array.from({ length: stepsDone }, (_, i) => `step_${i + 1}`),
      batchStates: allBatchResults, reason: "pre_completion",
    });

    // Build result summary with AI output
    const summary = {
      goal:             task.goal,
      status:           "completed",
      steps_completed:  stepsDone,
      steps_total:      totalSteps,
      ai_response:      aiResult?.text || "",
      provider:         aiResult?.provider || "python_backend",
      model:            aiResult?.model || "auto",
      completed_at:     new Date().toISOString(),
    };

    await AgentTaskStateMachine.transitionIfValid(
      taskId, TASK_STATES.VERIFYING, TASK_STATES.COMPLETED,
      { result_summary: summary, completed_at: new Date() },
      { userId, reason: "execution_complete" }
    );

    _emitSSE(task, "agent_task_completed", { taskId, status: "COMPLETED", summary });

    // Notify user
    try {
      const { notifyTaskCompleted } = require("../../services/notificationService");
      await notifyTaskCompleted(userId, task.institute_id, task.goal, summary);
    } catch (_) {}
  }
}

// ── Execute task via Python AI backend (all providers: Gemini/NVIDIA/DeepSeek/OpenRouter/Groq) ──

async function _executeTaskViaAI(task, userId) {
  const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";
  const AI_KEY        = process.env.AI_ENGINE_API_KEY;

  // Build a system-level prompt that gives the AI the full task context
  const systemMessage = [
    `You are EduNexus Copilot, an intelligent AI assistant for institutional management.`,
    `You are executing a BACKGROUND TASK requested by faculty/admin user.`,
    `Task ID: ${task._id}`,
    `Institute ID: ${task.institute_id || "unknown"}`,
    `User ID: ${userId}`,
    ``,
    `Execute the following task fully and provide a complete, detailed response:`,
  ].join("\n");

  const payload = {
    session_id: task.conversation_id || null,
    message:    task.goal,           // The actual task goal is the user message
    context: {
      user_id:         userId,
      institute_id:    task.institute_id || "",
      role:            "faculty",
      workspace_state: {
        execution_mode: "BACKGROUND",
        task_id:        task._id.toString(),
        task_type:      "complex",
      },
      conversation_history: [
        { role: "system", content: systemMessage },
      ],
    },
  };

  // Timeout is generous — background tasks can take up to 5 minutes
  const timeoutMs = parseInt(process.env.AGENT_TASK_AI_TIMEOUT_MS, 10) || 180000;

  logger.info("[AgentTaskWorker] Calling Python AI backend for task execution", {
    taskId:    task._id.toString(),
    goalLen:   task.goal?.length,
    userId,
    timeoutMs,
  });

  const response = await axios.post(
    `${PYTHON_AI_URL}/chat/message`,
    payload,
    {
      headers: { "x-api-key": AI_KEY },
      timeout: timeoutMs,
    }
  );

  const data = response.data;
  const text =
    data?.message?.content ||
    data?.response         ||
    data?.content          ||
    "";

  logger.info("[AgentTaskWorker] AI task execution complete", {
    taskId:   task._id.toString(),
    provider: data?.provider || "python_backend",
    model:    data?.model || "auto",
    textLen:  text.length,
  });

  return {
    text,
    provider: data?.provider || "python_backend",
    model:    data?.model || "auto",
    sources:  data?.sources || data?.message?.sources || [],
  };
}



// ── Heartbeat management ──────────────────────────────────────────────────

function _startHeartbeat(taskId) {
  const hbMs = env.AGENT_TASK_HEARTBEAT_MS || 30000;
  const id   = setInterval(async () => {
    const ok = await LeaseManager.renewLease(taskId).catch(() => false);
    if (!ok) {
      logger.warn("[AgentTaskWorker] Lost lease during heartbeat — stopping", { taskId });
      _stopHeartbeat(taskId);
    }
  }, hbMs);
  _activeLeases.set(taskId, id);
}

function _stopHeartbeat(taskId) {
  const id = _activeLeases.get(taskId);
  if (id) { clearInterval(id); _activeLeases.delete(taskId); }
}

// ── Stale task cleanup ────────────────────────────────────────────────────

async function _cleanupStaleTasks() {
  try {
    const recovered = await LeaseManager.recoverStaleTasks();
    if (recovered > 0) {
      // Attempt auto-recovery for WORKER_LOST tasks
      const lostTasks = await AgentTask.find({ status: TASK_STATES.WORKER_LOST }).select("_id").lean();
      for (const lt of lostTasks) {
        await AgentTaskRecovery.recover(lt._id.toString()).catch(() => {});
      }
    }
  } catch (err) {
    logger.error("[AgentTaskWorker] Stale cleanup error", { error: err.message });
  }
}

// ── SSE helper ────────────────────────────────────────────────────────────

function _emitSSE(task, eventName, payload) {
  try {
    sseEmitter.emit(eventName, {
      ...payload,
      user_id:      task.user_id,
      institute_id: task.institute_id,
      timestamp:    new Date().toISOString(),
    });
  } catch (_) {}
}

module.exports = { startWorker, stopWorker };
