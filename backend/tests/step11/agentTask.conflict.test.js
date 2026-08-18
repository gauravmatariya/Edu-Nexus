/**
 * tests/step11/agentTask.conflict.test.js
 * Tests for ConflictDetector — resource version detection, resolution strategies.
 */

"use strict";

const { ConflictDetector, CONFLICT_TYPES, RESOLUTION_STRATEGIES } = require("../../agent/tasks/ConflictDetector");

jest.mock("../../agent/tasks/AgentTaskStateMachine", () => ({
  AgentTaskStateMachine: { transitionIfValid: jest.fn().mockResolvedValue(true) },
  TASK_STATES: { CONFLICT_DETECTED: "CONFLICT_DETECTED", FAILED: "FAILED", REPLAN_REQUIRED: "REPLAN_REQUIRED" },
}));

describe("ConflictDetector — checkResourceVersion", () => {
  test("returns NONE when resource matches expected timestamp", () => {
    const ts       = new Date("2026-01-01T10:00:00Z");
    const resource = { _id: "r1", updatedAt: ts };
    const result   = ConflictDetector.checkResourceVersion(resource, ts);
    expect(result.hasConflict).toBe(false);
    expect(result.conflictType).toBe(CONFLICT_TYPES.NONE);
  });

  test("returns RESOURCE_MODIFIED when resource was updated after expected timestamp", () => {
    const expected = new Date("2026-01-01T10:00:00Z");
    const resource = { _id: "r1", updatedAt: new Date("2026-01-01T11:00:00Z") }; // 1 hour later
    const result   = ConflictDetector.checkResourceVersion(resource, expected);
    expect(result.hasConflict).toBe(true);
    expect(result.conflictType).toBe(CONFLICT_TYPES.RESOURCE_MODIFIED);
  });

  test("returns RESOURCE_DELETED when resource is null", () => {
    const result = ConflictDetector.checkResourceVersion(null, new Date());
    expect(result.hasConflict).toBe(true);
    expect(result.conflictType).toBe(CONFLICT_TYPES.RESOURCE_DELETED);
  });

  test("returns NONE when no expected timestamp provided (cannot detect)", () => {
    const resource = { _id: "r1", updatedAt: new Date() };
    const result   = ConflictDetector.checkResourceVersion(resource, null);
    expect(result.hasConflict).toBe(false);
  });
});

describe("ConflictDetector — detectConflict", () => {
  test("returns no conflict when checkpoint has no resource hints", async () => {
    const task       = { _id: "t1", user_id: "u1", status: "RUNNING" };
    const checkpoint = { resource_hints: [] };

    const result = await ConflictDetector.detectConflict(task, checkpoint);
    expect(result.hasConflict).toBe(false);
    expect(result.conflictType).toBe(CONFLICT_TYPES.NONE);
  });

  test("returns no conflict when checkpoint is null", async () => {
    const task = { _id: "t1", user_id: "u1", status: "RUNNING" };
    const result = await ConflictDetector.detectConflict(task, null);
    expect(result.hasConflict).toBe(false);
  });
});

describe("ConflictDetector — handleConflict", () => {
  const { AgentTaskStateMachine } = require("../../agent/tasks/AgentTaskStateMachine");

  beforeEach(() => {
    AgentTaskStateMachine.transitionIfValid.mockClear();
  });

  test("transitions to CONFLICT_DETECTED with ASK_USER strategy", async () => {
    await ConflictDetector.handleConflict("task-1", "RUNNING", "user-1", {
      hasConflict:       true,
      conflictType:      CONFLICT_TYPES.RESOURCE_DELETED,
      affectedResources: ["resource-123"],
      resolution:        RESOLUTION_STRATEGIES.ASK_USER,
    });

    expect(AgentTaskStateMachine.transitionIfValid).toHaveBeenCalledWith(
      "task-1", "RUNNING", "CONFLICT_DETECTED",
      expect.objectContaining({ requires_input: true }),
      expect.any(Object)
    );
  });

  test("transitions to FAILED with ABORT strategy", async () => {
    await ConflictDetector.handleConflict("task-1", "RUNNING", "user-1", {
      hasConflict:       true,
      conflictType:      CONFLICT_TYPES.SCHEMA_CHANGED,
      affectedResources: [],
      resolution:        RESOLUTION_STRATEGIES.ABORT,
    });

    expect(AgentTaskStateMachine.transitionIfValid).toHaveBeenCalledWith(
      "task-1", "RUNNING", "FAILED",
      expect.any(Object),
      expect.any(Object)
    );
  });

  test("transitions to REPLAN_REQUIRED with RELOAD_AND_REPLAN strategy", async () => {
    await ConflictDetector.handleConflict("task-1", "RUNNING", "user-1", {
      hasConflict:       true,
      conflictType:      CONFLICT_TYPES.SCHEMA_CHANGED,
      affectedResources: [],
      resolution:        RESOLUTION_STRATEGIES.RELOAD_AND_REPLAN,
    });

    expect(AgentTaskStateMachine.transitionIfValid).toHaveBeenCalledWith(
      "task-1", "RUNNING", "REPLAN_REQUIRED",
      expect.any(Object),
      expect.any(Object)
    );
  });
});
