/**
 * tests/step11/agentTask.stateMachine.test.js
 * Tests for AgentTaskStateMachine — legal/illegal transitions.
 */

"use strict";

const { AgentTaskStateMachine, TASK_STATES, TERMINAL_STATES, LEGAL_TRANSITIONS } = require("../../agent/tasks/AgentTaskStateMachine");

// Mock AgentTask and AgentTaskEvent
jest.mock("../../models/AgentTask", () => ({
  findOneAndUpdate: jest.fn(),
  findById:         jest.fn(),
  updateOne:        jest.fn(),
}));
jest.mock("../../models/AgentTaskEvent", () => ({
  append: jest.fn().mockResolvedValue({}),
}));

const AgentTask = require("../../models/AgentTask");

describe("AgentTaskStateMachine — Legal Transitions", () => {
  const allStates = Object.values(TASK_STATES);

  test("All states are defined in LEGAL_TRANSITIONS", () => {
    for (const s of allStates) {
      expect(LEGAL_TRANSITIONS).toHaveProperty(s);
    }
  });

  test("Terminal states have no outgoing transitions", () => {
    for (const s of TERMINAL_STATES) {
      expect(LEGAL_TRANSITIONS[s]).toEqual([]);
    }
  });

  test("CREATED → QUEUED is legal", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.CREATED, TASK_STATES.QUEUED)).toBe(true);
  });

  test("QUEUED → RUNNING is illegal (must go through INITIALIZING)", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.QUEUED, TASK_STATES.RUNNING)).toBe(false);
  });

  test("RUNNING → PAUSING is legal", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.RUNNING, TASK_STATES.PAUSING)).toBe(true);
  });

  test("COMPLETED → RUNNING is illegal (terminal)", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.COMPLETED, TASK_STATES.RUNNING)).toBe(false);
  });

  test("PAUSED → CANCELLED is legal", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.PAUSED, TASK_STATES.CANCELLED)).toBe(true);
  });

  test("WAITING_FOR_CONFIRMATION → RUNNING is legal (after confirm)", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.WAITING_FOR_CONFIRMATION, TASK_STATES.RUNNING)).toBe(true);
  });

  test("FAILED → COMPLETED is illegal (terminal)", () => {
    expect(AgentTaskStateMachine.canTransition(TASK_STATES.FAILED, TASK_STATES.COMPLETED)).toBe(false);
  });

  test("isTerminal correctly identifies terminal states", () => {
    expect(AgentTaskStateMachine.isTerminal(TASK_STATES.COMPLETED)).toBe(true);
    expect(AgentTaskStateMachine.isTerminal(TASK_STATES.FAILED)).toBe(true);
    expect(AgentTaskStateMachine.isTerminal(TASK_STATES.RUNNING)).toBe(false);
    expect(AgentTaskStateMachine.isTerminal(TASK_STATES.PAUSED)).toBe(false);
  });
});

describe("AgentTaskStateMachine — Persistence", () => {
  const taskId = "test-task-id";

  beforeEach(() => {
    AgentTask.findOneAndUpdate.mockReset();
  });

  test("transition() calls findOneAndUpdate with current status as precondition", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue({ _id: taskId, status: TASK_STATES.QUEUED });

    await AgentTaskStateMachine.transition(taskId, TASK_STATES.CREATED, TASK_STATES.QUEUED, {}, {});

    expect(AgentTask.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: taskId, status: TASK_STATES.CREATED },
      expect.objectContaining({ $set: expect.objectContaining({ status: TASK_STATES.QUEUED }) }),
      { new: true }
    );
  });

  test("transition() throws on illegal transition", async () => {
    await expect(
      AgentTaskStateMachine.transition(taskId, TASK_STATES.COMPLETED, TASK_STATES.RUNNING, {}, {})
    ).rejects.toThrow("Illegal transition");
  });

  test("transition() returns null if precondition fails (concurrent modification)", async () => {
    AgentTask.findOneAndUpdate.mockResolvedValue(null);

    const result = await AgentTaskStateMachine.transition(taskId, TASK_STATES.CREATED, TASK_STATES.QUEUED, {}, {});
    expect(result).toBeNull();
  });

  test("transitionIfValid() returns false for illegal transition (no throw)", async () => {
    const result = await AgentTaskStateMachine.transitionIfValid(
      taskId, TASK_STATES.COMPLETED, TASK_STATES.RUNNING, {}, {}
    );
    expect(result).toBe(false);
  });
});
