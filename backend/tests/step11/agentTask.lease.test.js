/**
 * tests/step11/agentTask.lease.test.js
 * Tests for LeaseManager — acquire, renew, release, stale detection, recovery.
 */

"use strict";

const { LeaseManager } = require("../../agent/tasks/LeaseManager");

jest.mock("../../models/AgentTask", () => ({
  findOneAndUpdate: jest.fn(),
  updateOne:        jest.fn().mockResolvedValue({}),
  find:             jest.fn(),
}));
jest.mock("../../agent/tasks/AgentTaskStateMachine", () => ({
  AgentTaskStateMachine: {
    transitionIfValid: jest.fn().mockResolvedValue(true),
  },
  TASK_STATES: { WORKER_LOST: "WORKER_LOST" },
}));
jest.mock("../../config/env", () => ({
  env: {
    AGENT_TASK_LEASE_MS:       300000,
    AGENT_TASK_HEARTBEAT_MS:   30000,
    AGENT_TASK_GRACE_PERIOD_MS:120000,
  },
}));

const AgentTask = require("../../models/AgentTask");

describe("LeaseManager — acquireLease", () => {
  beforeEach(() => AgentTask.findOneAndUpdate.mockReset());

  test("acquireLease returns task when lease acquired", async () => {
    const mockTask = { _id: "task-1", worker_id: "worker-1" };
    AgentTask.findOneAndUpdate.mockResolvedValue(mockTask);

    const result = await LeaseManager.acquireLease("task-1", "worker-1");
    expect(result).toEqual(mockTask);
  });

  test("acquireLease returns null when lease already held by another worker", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue(null);
    const result = await LeaseManager.acquireLease("task-1", "worker-2");
    expect(result).toBeNull();
  });

  test("acquireLease uses $or to check expired or null leases", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue(null);
    await LeaseManager.acquireLease("task-1", "worker-1");

    const query = AgentTask.findOneAndUpdate.mock.calls[0][0];
    expect(query).toHaveProperty("$or");
    expect(query.$or.some(c => c.worker_lease_until)).toBeTruthy();
  });
});

describe("LeaseManager — renewLease", () => {
  test("renewLease succeeds when worker holds lease", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue({ _id: "task-1" });
    const result = await LeaseManager.renewLease("task-1", "worker-1");
    expect(result).toBe(true);
  });

  test("renewLease fails when worker doesn't hold lease", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue(null);
    const result = await LeaseManager.renewLease("task-1", "wrong-worker");
    expect(result).toBe(false);
  });
});

describe("LeaseManager — detectStale", () => {
  test("detectStale queries for expired leases with grace period", async () => {
    AgentTask.find = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    const results = await LeaseManager.detectStale();
    expect(AgentTask.find).toHaveBeenCalledWith(
      expect.objectContaining({
        worker_lease_until: expect.any(Object),
        worker_id:          expect.any(Object),
      })
    );
    expect(results).toEqual([]);
  });

  test("detectStale only targets running/active statuses", async () => {
    AgentTask.find = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
    await LeaseManager.detectStale();

    const query = AgentTask.find.mock.calls[0][0];
    expect(query.status.$in).toContain("RUNNING");
    expect(query.status.$in).not.toContain("PAUSED");
    expect(query.status.$in).not.toContain("COMPLETED");
  });
});
