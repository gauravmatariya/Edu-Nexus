/**
 * agent/tasks/ResultAggregator.js — Batch result aggregation and final summary.
 *
 * Step 11: Result Aggregation.
 *
 * RULE: Progress percentages and result counts are based on ACTUAL task state
 * stored in the DB — never on LLM self-reported values.
 *
 * RULE: result_summary is a human-readable, factual statement based on real metrics.
 */

"use strict";

class ResultAggregator {
  /**
   * Aggregate results from multiple batch outcomes.
   *
   * @param {Array} batchResults — array from BatchProcessor.processBatch()
   * @returns {{ total, successful, failed, skipped, status, percentage }}
   */
  static aggregate(batchResults) {
    let total = 0, successful = 0, failed = 0, skipped = 0;

    for (const b of batchResults || []) {
      successful += b.successCount || 0;
      failed     += b.failCount    || 0;
      skipped    += b.skipCount    || 0;
    }
    total = successful + failed + skipped;

    const status = failed === 0
      ? "completed"
      : successful === 0
        ? "failed"
        : "partially_completed";

    const percentage = total > 0 ? Math.round((successful / total) * 100) : 0;

    return { total, successful, failed, skipped, status, percentage };
  }

  /**
   * Build a human-readable final summary based on ACTUAL task metrics.
   * Never uses LLM-generated text for the summary (security boundary).
   *
   * @param {object} task       — AgentTask document
   * @param {object} aggregated — output of aggregate()
   * @returns {string}
   */
  static buildFinalSummary(task, aggregated) {
    const { total, successful, failed, skipped, status } = aggregated;
    const goal = task.goal || "task";

    if (status === "completed") {
      return `${goal}: Completed successfully. ${successful} item(s) processed.`;
    }

    if (status === "failed") {
      return `${goal}: Failed. ${failed} item(s) could not be processed.`;
    }

    const parts = [`${goal}: Partially completed.`];
    if (successful > 0) parts.push(`${successful} succeeded.`);
    if (failed > 0)     parts.push(`${failed} failed.`);
    if (skipped > 0)    parts.push(`${skipped} skipped.`);
    if (task.warnings?.length) parts.push(`${task.warnings.length} warning(s).`);

    return parts.join(" ");
  }

  /**
   * Build a real-time progress payload for SSE / API response.
   * Based ONLY on DB-persisted task fields — never LLM self-report.
   *
   * @param {object} task — AgentTask document
   * @returns {{ completed, total, percentage, current_stage, batch_progress }}
   */
  static buildProgressPayload(task) {
    const progress = task.progress || {};
    const bc       = task.batch_config || {};

    return {
      completed:     progress.completed_units || task.completed_steps || 0,
      total:         progress.total_units     || task.total_steps     || 0,
      percentage:    progress.percentage      || 0,
      current_stage: progress.current_stage   || task.status || "RUNNING",
      is_indeterminate: progress.is_indeterminate || false,
      batch_progress:   bc.total_batches > 0 ? {
        completed: bc.completed_batches || 0,
        total:     bc.total_batches     || 0,
        failed:    bc.failed_batches    || 0,
      } : null,
      resource_usage: task.resource_usage || {},
    };
  }

  /**
   * Determine the final task status from aggregated results.
   * This is trusted runtime code — NOT LLM output.
   *
   * @param {object} aggregated — from aggregate()
   * @param {boolean} verificationPassed
   * @param {boolean} verificationAvailable
   * @returns {string} TASK_STATES value
   */
  static determineFinalStatus(aggregated, verificationPassed, verificationAvailable) {
    const { TASK_STATES } = require("./AgentTaskStateMachine");

    if (aggregated.failed > 0 && aggregated.successful === 0) {
      return TASK_STATES.FAILED;
    }

    if (aggregated.failed > 0) {
      return TASK_STATES.PARTIALLY_COMPLETED;
    }

    if (!verificationAvailable) {
      return TASK_STATES.COMPLETED_WITH_WARNINGS;
    }

    if (!verificationPassed) {
      return TASK_STATES.PARTIALLY_COMPLETED;
    }

    return TASK_STATES.COMPLETED;
  }
}

module.exports = { ResultAggregator };
