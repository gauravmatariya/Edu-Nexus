/**
 * tests/step11/agentTask.checkpoint.test.js
 * Tests for CheckpointManager — save, load, validate, hash integrity.
 */

"use strict";

const { CheckpointManager, CHECKPOINT_VALIDITY } = require("../../agent/tasks/CheckpointManager");

jest.mock("../../models/AgentTaskCheckpoint", () => ({
  create:     jest.fn(),
  findLatest: jest.fn(),
}));
jest.mock("../../models/AgentTask", () => ({
  updateOne: jest.fn().mockResolvedValue({}),
}));

const AgentTaskCheckpoint = require("../../models/AgentTaskCheckpoint");

const TASK_ID   = "task-123";
const USER_ID   = "user-abc";
const PLAN_VER  = "v1_sha256abc";
const PLAN_ID   = "plan-xyz";

describe("CheckpointManager — save", () => {
  beforeEach(() => AgentTaskCheckpoint.create.mockReset());

  test("save() creates a checkpoint with correct fields", async () => {
    AgentTaskCheckpoint.create.mockResolvedValue({ checkpoint_id: "ckpt-1" });

    const id = await CheckpointManager.save({
      taskId: TASK_ID, userId: USER_ID, planVersion: PLAN_VER, planId: PLAN_ID,
      completedSteps: ["step1", "step2"],
      batchStates: [{ batch_id: "batch_0", idempotency_key: "k1" }],
      reason: "step_completed",
    });

    expect(AgentTaskCheckpoint.create).toHaveBeenCalledWith(
      expect.objectContaining({
        task_id:      TASK_ID,
        user_id:      USER_ID,
        plan_version: PLAN_VER,
        completed_steps: ["step1", "step2"],
        reason:       "step_completed",
      })
    );
    expect(id).toBeDefined();
  });

  test("save() computes and stores a state_hash", async () => {
    AgentTaskCheckpoint.create.mockImplementation(async (doc) => doc);

    await CheckpointManager.save({
      taskId: TASK_ID, userId: USER_ID, planVersion: PLAN_VER, planId: PLAN_ID,
      completedSteps: ["step1"],
      reason: "batch_completed",
    });

    const callArgs = AgentTaskCheckpoint.create.mock.calls[0][0];
    expect(callArgs.state_hash).toMatch(/^[0-9a-f]{64}$/); // SHA-256 hex
  });
});

describe("CheckpointManager — validate", () => {
  test("returns VALID when plan version matches and hash is consistent", () => {
    const completedSteps = ["step1", "step2"];
    const hash = CheckpointManager.computeStateHash(TASK_ID, completedSteps, []);
    const checkpoint = { checkpoint_id: "ckpt-1", task_id: TASK_ID, plan_version: PLAN_VER, completed_steps: completedSteps, batch_states: [], state_hash: hash };

    const result = CheckpointManager.validate(checkpoint, PLAN_VER);
    expect(result.valid).toBe(CHECKPOINT_VALIDITY.VALID);
  });

  test("returns NOT_FOUND when checkpoint is null", () => {
    const result = CheckpointManager.validate(null, PLAN_VER);
    expect(result.valid).toBe(CHECKPOINT_VALIDITY.NOT_FOUND);
  });

  test("returns REPLAN_REQUIRED when plan version mismatches", () => {
    const checkpoint = { checkpoint_id: "ckpt-1", task_id: TASK_ID, plan_version: "v1_old", completed_steps: [] };
    const result = CheckpointManager.validate(checkpoint, "v2_new");
    expect(result.valid).toBe(CHECKPOINT_VALIDITY.REPLAN_REQUIRED);
  });

  test("returns STALE when state hash is corrupted", () => {
    const checkpoint = {
      checkpoint_id: "ckpt-1", task_id: TASK_ID,
      plan_version: PLAN_VER, completed_steps: ["step1"],
      batch_states: [], state_hash: "wrong_hash",
    };
    const result = CheckpointManager.validate(checkpoint, PLAN_VER);
    expect(result.valid).toBe(CHECKPOINT_VALIDITY.STALE);
  });
});

describe("CheckpointManager — computeStateHash", () => {
  test("same inputs produce same hash", () => {
    const h1 = CheckpointManager.computeStateHash("t1", ["a", "b"], []);
    const h2 = CheckpointManager.computeStateHash("t1", ["b", "a"], []); // order doesn't matter (sorted)
    expect(h1).toBe(h2);
  });

  test("different task IDs produce different hashes", () => {
    const h1 = CheckpointManager.computeStateHash("t1", ["a"], []);
    const h2 = CheckpointManager.computeStateHash("t2", ["a"], []);
    expect(h1).not.toBe(h2);
  });
});
