/**
 * agent/tasks/BatchProcessor.js — Bounded batch execution with idempotency.
 *
 * Step 11: Batch Processing.
 *
 * Processes work in bounded, idempotent batches.
 *
 * Safety guarantees:
 *   - Each batch has a deterministic idempotency_key: taskId::batchId::actionType
 *   - Completed batch IDs from checkpoint are NEVER re-executed
 *   - Partial failures do not abort subsequent batches
 *   - Total concurrency bounded by AGENT_MAX_BATCH_CONCURRENCY (default: 1)
 */

"use strict";

const { env }  = require("../../config/env");
const logger   = require("../../utils/logger");

class BatchProcessor {
  /**
   * Split items into bounded batches.
   *
   * @param {Array} items
   * @param {number} [batchSize]
   * @returns {Array<{ batchId: string, index: number, items: Array }>}
   */
  static createBatches(items, batchSize = null) {
    const size   = batchSize || env.AGENT_TASK_BATCH_SIZE || 50;
    const batches = [];

    for (let i = 0; i < items.length; i += size) {
      batches.push({
        batchId: `batch_${batches.length}`,
        index:   batches.length,
        items:   items.slice(i, i + size),
      });
    }
    return batches;
  }

  /**
   * Generate a deterministic idempotency key for a batch action.
   * Format: taskId::batchId::actionType
   */
  static getBatchIdempotencyKey(taskId, batchId, actionType) {
    return `${taskId}::${batchId}::${actionType}`;
  }

  /**
   * Process a single batch.
   * Skips batch if its batchId appears in completedBatchIds (idempotency guard).
   *
   * @param {object} params
   * @param {string}   params.taskId
   * @param {string}   params.batchId
   * @param {Array}    params.items       — items to process in this batch
   * @param {Function} params.processFn   — async (item, index) => { success, error?, output? }
   * @param {string}   params.actionType  — label for idempotency key
   * @param {string[]} params.completedBatchIds — batch IDs from checkpoint (skip these)
   * @returns {{ batchId, status, successCount, failCount, skipCount, idempotencyKey, results }}
   */
  static async processBatch({
    taskId,
    batchId,
    items,
    processFn,
    actionType = "default",
    completedBatchIds = [],
  }) {
    const idempotencyKey = BatchProcessor.getBatchIdempotencyKey(taskId, batchId, actionType);

    // ── Idempotency guard ─────────────────────────────────────────────────
    if (completedBatchIds.includes(batchId)) {
      logger.info("[BatchProcessor] Skipping already-completed batch", { taskId, batchId });
      return {
        batchId,
        status:          "skipped",
        successCount:    0,
        failCount:       0,
        skipCount:       items.length,
        idempotencyKey,
        results:         [],
      };
    }

    const results      = [];
    let successCount   = 0;
    let failCount      = 0;

    for (let i = 0; i < items.length; i++) {
      try {
        const result = await processFn(items[i], i);
        if (result?.success !== false) {
          successCount++;
          results.push({ index: i, success: true, output: result?.output || null });
        } else {
          failCount++;
          results.push({ index: i, success: false, error: result?.error || "Failed" });
        }
      } catch (err) {
        failCount++;
        results.push({ index: i, success: false, error: err.message });
        logger.warn("[BatchProcessor] Item failed in batch", {
          taskId, batchId, index: i, error: err.message,
        });
      }
    }

    const status = failCount === 0
      ? "completed"
      : successCount === 0
        ? "failed"
        : "partially_completed";

    logger.info("[BatchProcessor] Batch complete", {
      taskId, batchId, status, successCount, failCount, total: items.length,
    });

    return { batchId, status, successCount, failCount, skipCount: 0, idempotencyKey, results };
  }

  /**
   * Aggregate results from multiple batch outcomes.
   *
   * @param {Array} batchResults — array of processBatch() return values
   * @returns {{ total, successful, failed, skipped, status }}
   */
  static aggregateResults(batchResults) {
    let total = 0, successful = 0, failed = 0, skipped = 0;

    for (const b of batchResults) {
      total      += b.items?.length || (b.successCount + b.failCount + b.skipCount);
      successful += b.successCount || 0;
      failed     += b.failCount    || 0;
      skipped    += b.skipCount    || 0;
    }

    const status = failed === 0
      ? "completed"
      : successful === 0
        ? "failed"
        : "partially_completed";

    return { total, successful, failed, skipped, status };
  }
}

module.exports = { BatchProcessor };
