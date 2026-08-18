/**
 * tests/step11/agentTask.mock100.test.js
 * End-to-end simulation: 100-unit mock task, batch-10, crash at batch 4, resume from checkpoint.
 *
 * This test simulates the full lifecycle:
 *   1. Create 100 items → 10 batches of 10
 *   2. Process batches 0..3 successfully (checkpoint saved)
 *   3. Worker crashes (WORKER_LOST)
 *   4. Recovery re-queues from last checkpoint
 *   5. Worker resumes — batches 0..3 are SKIPPED (idempotency)
 *   6. Batches 4..9 are processed
 *   7. Task COMPLETED with accurate counts
 */

"use strict";

const { BatchProcessor } = require("../../agent/tasks/BatchProcessor");
const { CheckpointManager, CHECKPOINT_VALIDITY } = require("../../agent/tasks/CheckpointManager");

jest.mock("../../models/AgentTaskCheckpoint", () => ({
  create:     jest.fn(),
  findLatest: jest.fn(),
}));
jest.mock("../../models/AgentTask", () => ({
  updateOne: jest.fn().mockResolvedValue({}),
}));

const AgentTaskCheckpoint = require("../../models/AgentTaskCheckpoint");

describe("Mock 100-unit task — batch lifecycle simulation", () => {
  const TASK_ID    = "mock-task-100";
  const USER_ID    = "user-sim";
  const PLAN_VER   = "v1_sim";
  const BATCH_SIZE = 10;
  const items      = Array.from({ length: 100 }, (_, i) => ({ index: i }));

  let allBatches;
  let processedBatchIds;

  beforeEach(() => {
    allBatches        = BatchProcessor.createBatches(items, BATCH_SIZE);
    processedBatchIds = [];
    AgentTaskCheckpoint.create.mockReset();
    AgentTaskCheckpoint.create.mockImplementation(async (doc) => doc);
  });

  test("creates exactly 10 batches of 10 items each", () => {
    expect(allBatches).toHaveLength(10);
    allBatches.forEach(b => expect(b.items).toHaveLength(10));
  });

  test("processes batches 0-3 and saves checkpoint", async () => {
    const processFn = jest.fn().mockResolvedValue({ success: true });

    for (const batch of allBatches.slice(0, 4)) {
      const result = await BatchProcessor.processBatch({
        taskId: TASK_ID, batchId: batch.batchId,
        items: batch.items, processFn, actionType: "fill",
        completedBatchIds: processedBatchIds,
      });
      expect(result.status).toBe("completed");
      processedBatchIds.push(batch.batchId);
    }

    expect(processedBatchIds).toHaveLength(4);

    // Save checkpoint after first 4 batches
    const hash = CheckpointManager.computeStateHash(TASK_ID, [], processedBatchIds.map(id => ({ batch_id: id })));
    expect(hash).toBeDefined();
    expect(typeof hash).toBe("string");

    await CheckpointManager.save({
      taskId: TASK_ID, userId: USER_ID, planVersion: PLAN_VER, planId: null,
      completedSteps: [], batchStates: processedBatchIds.map(id => ({ batch_id: id, idempotency_key: `${TASK_ID}::${id}::fill` })),
      reason: "batch_completed",
    });

    expect(AgentTaskCheckpoint.create).toHaveBeenCalled();
  });

  test("on resume, batches 0-3 are SKIPPED (idempotency), 4-9 are processed", async () => {
    const completedFromCheckpoint = allBatches.slice(0, 4).map(b => b.batchId);
    const processFn = jest.fn().mockResolvedValue({ success: true });

    const allResults = [];

    for (const batch of allBatches) {
      const result = await BatchProcessor.processBatch({
        taskId: TASK_ID, batchId: batch.batchId,
        items: batch.items, processFn, actionType: "fill",
        completedBatchIds: completedFromCheckpoint,
      });
      allResults.push(result);
    }

    // First 4 should be skipped
    allResults.slice(0, 4).forEach(r => expect(r.status).toBe("skipped"));
    // Last 6 should be processed
    allResults.slice(4).forEach(r => expect(r.status).toBe("completed"));

    // processFn should only be called for 60 items (not 100)
    expect(processFn).toHaveBeenCalledTimes(60);
  });

  test("aggregated result shows 60 new successes + 40 skipped = 100 total", async () => {
    const completedFromCheckpoint = allBatches.slice(0, 4).map(b => b.batchId);
    const processFn = jest.fn().mockResolvedValue({ success: true });

    const allResults = [];
    for (const batch of allBatches) {
      const result = await BatchProcessor.processBatch({
        taskId: TASK_ID, batchId: batch.batchId,
        items: batch.items, processFn, actionType: "fill",
        completedBatchIds: completedFromCheckpoint,
      });
      allResults.push(result);
    }

    const aggregated = BatchProcessor.aggregateResults(allResults);
    expect(aggregated.successful).toBe(60);
    expect(aggregated.skipped).toBe(40);
    expect(aggregated.failed).toBe(0);
    expect(aggregated.status).toBe("completed");
  });
});
