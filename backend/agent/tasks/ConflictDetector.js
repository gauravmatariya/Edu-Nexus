/**
 * agent/tasks/ConflictDetector.js — External state conflict detection.
 *
 * Step 11: Conflict Detection.
 *
 * Detects when resources targeted by a long-running task have been modified
 * externally since the task's last checkpoint.
 *
 * Conflict types:
 *   RESOURCE_MODIFIED — record updated since checkpoint
 *   RESOURCE_DELETED  — record deleted
 *   SCHEMA_CHANGED    — module/form schema changed
 *   PERMISSIONS_CHANGED — user lost required permission mid-task
 *
 * Resolution strategies:
 *   RELOAD_AND_REPLAN — reload updated resource, re-run planning
 *   ASK_USER          — set WAITING_FOR_INPUT with conflict question
 *   SKIP              — skip the conflicted resource and continue
 *   ABORT             — fail the task
 */

"use strict";

const AgentTask  = require("../../models/AgentTask");
const { AgentTaskStateMachine, TASK_STATES } = require("./AgentTaskStateMachine");
const logger     = require("../../utils/logger");

const CONFLICT_TYPES = Object.freeze({
  RESOURCE_MODIFIED:    "RESOURCE_MODIFIED",
  RESOURCE_DELETED:     "RESOURCE_DELETED",
  SCHEMA_CHANGED:       "SCHEMA_CHANGED",
  PERMISSIONS_CHANGED:  "PERMISSIONS_CHANGED",
  NONE:                 "NONE",
});

const RESOLUTION_STRATEGIES = Object.freeze({
  RELOAD_AND_REPLAN: "RELOAD_AND_REPLAN",
  ASK_USER:          "ASK_USER",
  SKIP:              "SKIP",
  ABORT:             "ABORT",
});

class ConflictDetector {
  /**
   * Check if a specific resource version matches what the task expected.
   *
   * @param {object} resource          — { _id, updatedAt } or { _id, deletedAt }
   * @param {Date}   expectedTimestamp — updatedAt at checkpoint time
   * @returns {{ hasConflict: boolean, conflictType: string }}
   */
  static checkResourceVersion(resource, expectedTimestamp) {
    if (!resource) {
      return { hasConflict: true, conflictType: CONFLICT_TYPES.RESOURCE_DELETED };
    }

    if (!expectedTimestamp) {
      // No expected timestamp — cannot detect conflict, assume clean
      return { hasConflict: false, conflictType: CONFLICT_TYPES.NONE };
    }

    const resourceTs  = new Date(resource.updatedAt || resource.updated_at);
    const expectedTs  = new Date(expectedTimestamp);

    if (resourceTs > expectedTs) {
      return { hasConflict: true, conflictType: CONFLICT_TYPES.RESOURCE_MODIFIED };
    }

    return { hasConflict: false, conflictType: CONFLICT_TYPES.NONE };
  }

  /**
   * Run conflict detection for a task based on its checkpoint.
   * Override this method to add domain-specific resource lookups.
   *
   * @param {object} task       — AgentTask document (lean)
   * @param {object} checkpoint — AgentTaskCheckpoint document (lean), may be null
   * @returns {{ hasConflict: boolean, conflictType: string, affectedResources: string[], resolution: string }}
   */
  static async detectConflict(task, checkpoint) {
    // Base implementation — no domain-specific resource checking.
    // The AgentTaskWorker or domain agents should override via resource_hints
    // stored in the checkpoint.

    const conflicts     = [];
    const resourceHints = checkpoint?.resource_hints || [];

    for (const hint of resourceHints) {
      // hint: { model, id, expectedUpdatedAt }
      try {
        const Model    = _getModel(hint.model);
        if (!Model) continue;

        const resource = await Model.findById(hint.id).select("_id updatedAt").lean();
        const check    = ConflictDetector.checkResourceVersion(resource, hint.expectedUpdatedAt);

        if (check.hasConflict) {
          conflicts.push({ ...hint, conflictType: check.conflictType });
        }
      } catch (_) {
        // Resource check failure — non-fatal, continue
      }
    }

    if (conflicts.length === 0) {
      return {
        hasConflict:      false,
        conflictType:     CONFLICT_TYPES.NONE,
        affectedResources:[],
        resolution:       null,
      };
    }

    const resolution = _deriveResolution(conflicts, task);
    return {
      hasConflict:       true,
      conflictType:      conflicts[0].conflictType,
      affectedResources: conflicts.map(c => String(c.id)),
      resolution,
    };
  }

  /**
   * Handle a detected conflict — transitions task state and sets pending question.
   */
  static async handleConflict(taskId, taskStatus, userId, conflictResult) {
    const { conflictType, affectedResources, resolution } = conflictResult;

    logger.warn("[ConflictDetector] Conflict detected", {
      taskId, conflictType, affectedResources, resolution,
    });

    if (resolution === RESOLUTION_STRATEGIES.ASK_USER) {
      const { randomUUID } = require("crypto");
      const questionId     = randomUUID();

      await AgentTaskStateMachine.transitionIfValid(
        taskId, taskStatus, TASK_STATES.CONFLICT_DETECTED,
        {
          requires_input:   true,
          pending_question: {
            question_id:     questionId,
            question:        `Some resources changed since this task started (${affectedResources.slice(0,3).join(", ")}). Would you like to reload and continue, skip affected items, or cancel?`,
            context_summary: `Conflict type: ${conflictType}. Affected: ${affectedResources.length} resource(s).`,
            expected_format: "choice",
            choices:         ["reload_and_continue", "skip_affected", "cancel"],
            asked_at:        new Date(),
            expires_at:      new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h
          },
        },
        { userId, reason: "conflict_detected" }
      );
      return;
    }

    if (resolution === RESOLUTION_STRATEGIES.ABORT) {
      await AgentTaskStateMachine.transitionIfValid(
        taskId, taskStatus, TASK_STATES.FAILED,
        { failure_reason: `Task aborted due to unresolvable conflict: ${conflictType}` },
        { userId, reason: "conflict_abort" }
      );
      return;
    }

    if (resolution === RESOLUTION_STRATEGIES.RELOAD_AND_REPLAN) {
      await AgentTaskStateMachine.transitionIfValid(
        taskId, taskStatus, TASK_STATES.REPLAN_REQUIRED,
        {},
        { userId, reason: "conflict_replan" }
      );
    }
    // SKIP: caller continues without conflicted resources
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────
function _getModel(modelName) {
  const modelMap = {
    "KnowledgeRecord": () => require("../../models/KnowledgeRecord"),
    "AssignedModule":  () => require("../../models/AssignedModule"),
    "Module":          () => require("../../models/Module"),
  };
  try { return modelMap[modelName] ? modelMap[modelName]() : null; }
  catch (_) { return null; }
}

function _deriveResolution(conflicts, task) {
  if (conflicts.some(c => c.conflictType === CONFLICT_TYPES.RESOURCE_DELETED)) {
    return RESOLUTION_STRATEGIES.ASK_USER;
  }
  if (conflicts.some(c => c.conflictType === CONFLICT_TYPES.SCHEMA_CHANGED)) {
    return RESOLUTION_STRATEGIES.RELOAD_AND_REPLAN;
  }
  return RESOLUTION_STRATEGIES.ASK_USER;
}

module.exports = {
  ConflictDetector,
  CONFLICT_TYPES,
  RESOLUTION_STRATEGIES,
};
