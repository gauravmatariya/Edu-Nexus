/**
 * tests/step11/agentTask.resume.test.js
 * Tests for AgentTaskRecovery — resume from checkpoint, plan version mismatch.
 */

"use strict";

const { AgentTaskRecovery } = require("../../agent/tasks/AgentTaskRecovery");

jest.mock("../../models/AgentTask", () => ({
  findById: jest.fn(),
}));
jest.mock("../../agent/tasks/CheckpointManager", () => ({
  CheckpointManager: { load: jest.fn() },
  CHECKPOINT_VALIDITY: { VALID: "VALID" },
}));
jest.mock("../../agent/tasks/AgentTaskStateMachine", () => ({
  AgentTaskStateMachine: { transitionIfValid: jest.fn().mockResolvedValue(true) },
  TASK_STATES: {
    WORKER_LOST: "WORKER_LOST",
    RESUMING:    "RESUMING",
    RUNNING:     "RUNNING",
    FAILED:      "FAILED",
  },
}));

const AgentTask   = require("../../models/AgentTask");
const { CheckpointManager } = require("../../agent/tasks/CheckpointManager");
const { AgentTaskStateMachine, TASK_STATES } = require("../../agent/tasks/AgentTaskStateMachine");

function makeTask(overrides = {}) {
  return {
    _id:                  { toString: () => "task-1" },
    user_id:              "user-1",
    status:               TASK_STATES.WORKER_LOST,
    retry_count:          0,
    max_retries:          3,
    requires_confirmation: false,
    plan_id:              "plan-1",
    ...overrides,
  };
}

describe("AgentTaskRecovery — canSafelyResume", () => {
  test("can resume read-only task without checkpoint", () => {
    const task       = makeTask({ requires_confirmation: false });
    const checkpoint = null;
    const result     = AgentTaskRecovery.canSafelyResume(task, checkpoint);
    expect(result.canResume).toBe(true);
  });

  test("cannot resume write task without checkpoint", () => {
    const task   = makeTask({ requires_confirmation: true });
    const result = AgentTaskRecovery.canSafelyResume(task, null);
    expect(result.canResume).toBe(false);
    expect(result.reason).toContain("No checkpoint");
  });

  test("can always resume when checkpoint exists", () => {
    const task       = makeTask({ requires_confirmation: true });
    const checkpoint = { checkpoint_id: "ckpt-1" };
    const result     = AgentTaskRecovery.canSafelyResume(task, checkpoint);
    expect(result.canResume).toBe(true);
  });
});

describe("AgentTaskRecovery — recover", () => {
  beforeEach(() => {
    AgentTask.findById.mockReset();
    CheckpointManager.load.mockReset();
    AgentTaskStateMachine.transitionIfValid.mockReset().mockResolvedValue(true);
  });

  test("returns not recovered when task not found", async () => {
    AgentTask.findById.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    const result = await AgentTaskRecovery.recover("task-999");
    expect(result.recovered).toBe(false);
    expect(result.reason).toBe("Task not found");
  });

  test("returns not recovered when task is not WORKER_LOST", async () => {
    AgentTask.findById.mockResolvedValue({ ...makeTask(), status: "RUNNING", lean: jest.fn().mockReturnThis() });
    // toJSON / lean call
    AgentTask.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ ...makeTask(), status: "RUNNING" }),
    });

    const result = await AgentTaskRecovery.recover("task-1");
    expect(result.recovered).toBe(false);
  });

  test("fails when max_retries exceeded", async () => {
    AgentTask.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue(makeTask({ retry_count: 3, max_retries: 3 })),
    });
    CheckpointManager.load.mockResolvedValue(null);

    const result = await AgentTaskRecovery.recover("task-1");
    expect(result.recovered).toBe(false);
    expect(result.reason).toContain("Max retries");
  });

  test("successfully recovers task with checkpoint", async () => {
    AgentTask.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue(makeTask({ requires_confirmation: true })),
    });
    CheckpointManager.load.mockResolvedValue({ checkpoint_id: "ckpt-1" });

    const result = await AgentTaskRecovery.recover("task-1");
    expect(result.recovered).toBe(true);
    expect(AgentTaskStateMachine.transitionIfValid).toHaveBeenCalledWith(
      "task-1", TASK_STATES.WORKER_LOST, TASK_STATES.RESUMING,
      expect.any(Object), expect.any(Object)
    );
  });
});
