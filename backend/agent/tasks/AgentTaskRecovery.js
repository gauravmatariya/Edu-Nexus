/**
 * agent/tasks/AgentTaskRecovery.js — Worker failure recovery logic.
 *
 * Step 11: Heartbeat Failure Recovery.
 *
 * When a worker disappears:
 *   1. LeaseManager detects stale lease → WORKER_LOST
 *   2. AgentTaskRecovery inspects last checkpoint
 *   3. Determines whether task can safely resume
 *   4. Transitions task back to RESUMING if safe
 *
 * RULE: Never blindly restart from step 1.
 * RULE: Never duplicate an already-completed write action.
 */

"use strict";

const AgentTask           = require("../../models/AgentTask");
const { CheckpointManager, CHECKPOINT_VALIDITY } = require("./CheckpointManager");
const { AgentTaskStateMachine, TASK_STATES }     = require("./AgentTaskStateMachine");
const logger              = require("../../utils/logger");

class AgentTaskRecovery {
  /**
   * Attempt to recover a WORKER_LOST task.
   *
   * @param {string} taskId
   * @returns {{ recovered: boolean, reason: string }}
   */
  static async recover(taskId) {
    const task = await AgentTask.findById(taskId).lean();
    if (!task) return { recovered: false, reason: "Task not found" };

    if (task.status !== TASK_STATES.WORKER_LOST) {
      return { recovered: false, reason: `Task status is ${task.status}, not WORKER_LOST` };
    }

    // ── 1. Check retry budget ─────────────────────────────────────────────
    if (task.retry_count >= (task.max_retries || 3)) {
      await AgentTaskStateMachine.transitionIfValid(
        taskId, task.status, TASK_STATES.FAILED,
        { failure_reason: "Maximum retries exceeded after worker failure" },
        { userId: task.user_id, reason: "max_retries_exceeded" }
      );
      return { recovered: false, reason: "Max retries exceeded" };
    }

    // ── 2. Load checkpoint ────────────────────────────────────────────────
    const checkpoint = await CheckpointManager.load(taskId, task.user_id);

    // ── 3. Determine if safe to resume ───────────────────────────────────
    const { canResume, reason } = AgentTaskRecovery.canSafelyResume(task, checkpoint);

    if (!canResume) {
      logger.warn("[AgentTaskRecovery] Cannot safely resume — failing task", { taskId, reason });
      await AgentTaskStateMachine.transitionIfValid(
        taskId, task.status, TASK_STATES.FAILED,
        { failure_reason: `Recovery failed: ${reason}` },
        { userId: task.user_id, reason: "recovery_unsafe" }
      );
      return { recovered: false, reason };
    }

    // ── 4. Re-queue for resumption ────────────────────────────────────────
    const ok = await AgentTaskStateMachine.transitionIfValid(
      taskId, task.status, TASK_STATES.RESUMING,
      { retry_count: (task.retry_count || 0) + 1 },
      { userId: task.user_id, reason: "worker_recovery" }
    );

    if (ok) {
      // Put back in queue so a worker picks it up
      await AgentTaskStateMachine.transitionIfValid(
        taskId, TASK_STATES.RESUMING, TASK_STATES.RUNNING,
        {},
        { userId: task.user_id }
      );
      logger.info("[AgentTaskRecovery] Task queued for resumption", {
        taskId, checkpointId: checkpoint?.checkpoint_id,
      });
      return { recovered: true, reason: "Queued for resumption from checkpoint" };
    }

    return { recovered: false, reason: "State transition failed" };
  }

  /**
   * Determine if a task can safely resume from its last checkpoint.
   *
   * @param {object} task        — task document (lean)
   * @param {object} checkpoint  — checkpoint document (lean), may be null
   * @returns {{ canResume: boolean, reason: string }}
   */
  static canSafelyResume(task, checkpoint) {
    // Tasks with no checkpoint can only resume if they haven't started real writes
    if (!checkpoint) {
      // Re-queue from beginning only if read-only task
      const isReadOnly = !task.requires_confirmation; // Heuristic: write tasks require confirmation
      if (!isReadOnly) {
        return {
          canResume: false,
          reason: "No checkpoint found and task involves write operations — cannot safely resume",
        };
      }
      return { canResume: true, reason: "No checkpoint, read-only task — restart from beginning" };
    }

    // Checkpoint exists — always resumable from checkpoint
    return { canResume: true, reason: `Resume from checkpoint ${checkpoint.checkpoint_id}` };
  }
}

module.exports = { AgentTaskRecovery };
