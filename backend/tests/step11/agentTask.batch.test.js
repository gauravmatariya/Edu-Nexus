/**
 * tests/step11/agentTask.batch.test.js
 * Tests for BatchProcessor — batch processing, idempotency, partial failure.
 */

"use strict";

const { BatchProcessor } = require("../../agent/tasks/BatchProcessor");

jest.mock("../../config/env", () => ({
  env: { AGENT_TASK_BATCH_SIZE: 50 },
}));

describe("BatchProcessor — createBatches", () => {
  test("splits 100 items into 2 batches of 50", () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    const batches = BatchProcessor.createBatches(items, 50);
    expect(batches).toHaveLength(2);
    expect(batches[0].items).toHaveLength(50);
    expect(batches[1].items).toHaveLength(50);
  });

  test("assigns unique batchId to each batch", () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    const batches = BatchProcessor.createBatches(items, 3);
    const ids = batches.map(b => b.batchId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("handles empty items", () => {
    const batches = BatchProcessor.createBatches([], 50);
    expect(batches).toHaveLength(0);
  });

  test("single item creates one batch", () => {
    const batches = BatchProcessor.createBatches([42], 50);
    expect(batches).toHaveLength(1);
    expect(batches[0].items).toEqual([42]);
  });
});

describe("BatchProcessor — getBatchIdempotencyKey", () => {
  test("generates deterministic key", () => {
    const k1 = BatchProcessor.getBatchIdempotencyKey("task-1", "batch_0", "fill");
    const k2 = BatchProcessor.getBatchIdempotencyKey("task-1", "batch_0", "fill");
    expect(k1).toBe(k2);
    expect(k1).toBe("task-1::batch_0::fill");
  });

  test("different task produces different key", () => {
    const k1 = BatchProcessor.getBatchIdempotencyKey("task-1", "batch_0", "fill");
    const k2 = BatchProcessor.getBatchIdempotencyKey("task-2", "batch_0", "fill");
    expect(k1).not.toBe(k2);
  });
});

describe("BatchProcessor — processBatch", () => {
  test("skips batch if batchId is in completedBatchIds (idempotency)", async () => {
    const processFn = jest.fn().mockResolvedValue({ success: true });

    const result = await BatchProcessor.processBatch({
      taskId:           "task-1",
      batchId:          "batch_0",
      items:            [1, 2, 3],
      processFn,
      actionType:       "fill",
      completedBatchIds:["batch_0"], // Already done
    });

    expect(processFn).not.toHaveBeenCalled();
    expect(result.status).toBe("skipped");
    expect(result.skipCount).toBe(3);
  });

  test("processes all items and returns completed status on full success", async () => {
    const processFn = jest.fn().mockResolvedValue({ success: true });

    const result = await BatchProcessor.processBatch({
      taskId:    "task-1",
      batchId:   "batch_1",
      items:     [1, 2, 3],
      processFn,
      actionType: "fill",
    });

    expect(processFn).toHaveBeenCalledTimes(3);
    expect(result.status).toBe("completed");
    expect(result.successCount).toBe(3);
    expect(result.failCount).toBe(0);
  });

  test("returns partially_completed when some items fail", async () => {
    let callCount = 0;
    const processFn = jest.fn().mockImplementation(async () => {
      callCount++;
      return callCount % 2 === 0 ? { success: false, error: "Fail" } : { success: true };
    });

    const result = await BatchProcessor.processBatch({
      taskId:    "task-1",
      batchId:   "batch_2",
      items:     [1, 2, 3, 4],
      processFn,
    });

    expect(result.status).toBe("partially_completed");
    expect(result.successCount).toBeGreaterThan(0);
    expect(result.failCount).toBeGreaterThan(0);
  });

  test("handles thrown exceptions in processFn without crashing", async () => {
    const processFn = jest.fn().mockRejectedValue(new Error("DB timeout"));

    const result = await BatchProcessor.processBatch({
      taskId:    "task-1",
      batchId:   "batch_3",
      items:     [1],
      processFn,
    });

    expect(result.status).toBe("failed");
    expect(result.failCount).toBe(1);
  });
});

describe("BatchProcessor — aggregateResults", () => {
  test("aggregates multiple batch results correctly", () => {
    const batchResults = [
      { successCount: 10, failCount: 0, skipCount: 0 },
      { successCount: 8,  failCount: 2, skipCount: 0 },
      { successCount: 0,  failCount: 0, skipCount: 5 },
    ];
    const agg = BatchProcessor.aggregateResults(batchResults);
    expect(agg.successful).toBe(18);
    expect(agg.failed).toBe(2);
    expect(agg.skipped).toBe(5);
    expect(agg.status).toBe("partially_completed");
  });

  test("returns completed when no failures", () => {
    const agg = BatchProcessor.aggregateResults([{ successCount: 10, failCount: 0, skipCount: 0 }]);
    expect(agg.status).toBe("completed");
  });

  test("returns failed when all fail", () => {
    const agg = BatchProcessor.aggregateResults([{ successCount: 0, failCount: 5, skipCount: 0 }]);
    expect(agg.status).toBe("failed");
  });
});
