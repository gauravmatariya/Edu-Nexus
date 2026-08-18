/**
 * agent/tasks/CheckpointManager.js — Persistent checkpoint save/load/validate.
 *
 * Step 11: Checkpoint System.
 *
 * Checkpoints are saved at meaningful boundaries only:
 *   - After each completed plan step
 *   - After each completed batch
 *   - Before pausing
 *   - Before waiting for user input/confirmation
 *   - After successful write actions
 *
 * NEVER stored: raw model prompts, chain-of-thought, reasoning dumps.
 */

"use strict";

const { randomUUID }       = require("crypto");
const crypto               = require("crypto");
const AgentTaskCheckpoint  = require("../../models/AgentTaskCheckpoint");
const AgentTask            = require("../../models/AgentTask");
const logger               = require("../../utils/logger");

// ── Checkpoint validation results ─────────────────────────────────────────
const CHECKPOINT_VALIDITY = Object.freeze({
  VALID:            "VALID",
  REPLAN_REQUIRED:  "REPLAN_REQUIRED",
  STALE:            "STALE",
  NOT_FOUND:        "NOT_FOUND",
});

class CheckpointManager {
  /**
   * Save a checkpoint after a meaningful boundary.
   *
   * @param {object} params
   * @param {string}   params.taskId
   * @param {string}   params.userId
   * @param {string}   params.planVersion       — current plan hash
   * @param {string}   params.planId
   * @param {string}   [params.stepId]          — step that just completed
   * @param {string[]} params.completedSteps    — all completed step IDs
   * @param {Array}    [params.batchStates]     — batch completion records
   * @param {Array}    [params.stepOutputs]     — compact output refs (NOT raw text)
   * @param {string[]} [params.artifactRefs]    — artifact IDs
   * @param {Array}    [params.verificationResults]
   * @param {string}   [params.reason]          — why checkpoint was created
   * @returns {string}  checkpoint_id
   */
  static async save({
    taskId, userId, planVersion, planId,
    stepId = null, completedSteps = [], batchStates = [],
    stepOutputs = [], artifactRefs = [], verificationResults = [],
    reason = "step_completed",
  }) {
    const checkpointId = randomUUID();
    const stateHash    = CheckpointManager.computeStateHash(taskId, completedSteps, batchStates);

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    await AgentTaskCheckpoint.create({
      checkpoint_id:        checkpointId,
      task_id:              taskId,
      user_id:              userId,
      plan_version:         planVersion,
      plan_id:              planId || null,
      step_id:              stepId,
      completed_steps:      completedSteps,
      batch_states:         batchStates,
      step_outputs:         stepOutputs,
      artifact_refs:        artifactRefs,
      verification_results: verificationResults,
      state_hash:           stateHash,
      reason,
      expires_at:           expiresAt,
    });

    // Update task's checkpoint reference
    await AgentTask.updateOne(
      { _id: taskId },
      { $set: { checkpoint_id: checkpointId } }
    );

    logger.info("[CheckpointManager] Checkpoint saved", {
      taskId, checkpointId, completedSteps: completedSteps.length, reason,
    });

    return checkpointId;
  }

  /**
   * Load the latest valid checkpoint for a task.
   *
   * @param {string} taskId
   * @param {string} userId — ownership verification
   * @returns {object|null}
   */
  static async load(taskId, userId) {
    const checkpoint = await AgentTaskCheckpoint.findLatest(taskId, userId);
    if (!checkpoint) {
      logger.info("[CheckpointManager] No checkpoint found", { taskId });
      return null;
    }
    return checkpoint;
  }

  /**
   * Validate a checkpoint against the current plan version.
   *
   * @param {object} checkpoint  — loaded checkpoint doc
   * @param {string} currentPlanVersion — current plan hash
   * @returns {{ valid: string, details: string }}
   */
  static validate(checkpoint, currentPlanVersion) {
    if (!checkpoint) {
      return { valid: CHECKPOINT_VALIDITY.NOT_FOUND, details: "No checkpoint exists" };
    }

    if (!currentPlanVersion || checkpoint.plan_version !== currentPlanVersion) {
      return {
        valid:   CHECKPOINT_VALIDITY.REPLAN_REQUIRED,
        details: `Plan version mismatch: checkpoint=${checkpoint.plan_version} current=${currentPlanVersion}`,
      };
    }

    // Check state hash integrity
    const expectedHash = CheckpointManager.computeStateHash(
      checkpoint.task_id,
      checkpoint.completed_steps || [],
      checkpoint.batch_states   || []
    );
    if (checkpoint.state_hash && checkpoint.state_hash !== expectedHash) {
      logger.warn("[CheckpointManager] State hash mismatch — checkpoint may be corrupted", {
        taskId: checkpoint.task_id, checkpointId: checkpoint.checkpoint_id,
      });
      return { valid: CHECKPOINT_VALIDITY.STALE, details: "State hash mismatch" };
    }

    return { valid: CHECKPOINT_VALIDITY.VALID, details: "Checkpoint is valid" };
  }

  /**
   * Compute a deterministic SHA-256 hash of task state.
   * Used for tamper detection.
   */
  static computeStateHash(taskId, completedSteps, batchStates) {
    const payload = JSON.stringify({
      taskId,
      completedSteps: [...completedSteps].sort(),
      batchIds:       (batchStates || []).map(b => b.batch_id).sort(),
    });
    return crypto.createHash("sha256").update(payload).digest("hex");
  }
}

module.exports = { CheckpointManager, CHECKPOINT_VALIDITY };
