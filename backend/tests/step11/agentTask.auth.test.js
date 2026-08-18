/**
 * tests/step11/agentTask.auth.test.js
 * Tests for ResumeAuthValidator — permission recheck, confirmation expiry, cross-user.
 */

"use strict";

const { ResumeAuthValidator } = require("../../agent/tasks/ResumeAuthValidator");

jest.mock("../../models/User", () => ({
  User: {
    findById: jest.fn(),
  },
}));
jest.mock("../../agent/permissions/PermissionResolver", () => ({
  PermissionResolver: {
    fromUser: jest.fn(),
  },
}));
jest.mock("../../agent/tasks/AgentTaskStateMachine", () => ({
  AgentTaskStateMachine: { transitionIfValid: jest.fn().mockResolvedValue(true) },
  TASK_STATES: { BLOCKED: "BLOCKED", WAITING_FOR_CONFIRMATION: "WAITING_FOR_CONFIRMATION" },
}));

const { User }              = require("../../models/User");
const { PermissionResolver } = require("../../agent/permissions/PermissionResolver");

const MOCK_USER = {
  _id:          "user-123",
  role:         "faculty",
  instituteName:"Test Institute",
  permissions:  [],
  isActive:     true,
  isLocked:     false,
};

function makeTask(overrides = {}) {
  return {
    _id:              "task-abc",
    user_id:          "user-123",
    institute_id:     "Test Institute",
    status:           "RUNNING",
    requires_confirmation: false,
    confirmation_state:    {},
    required_permissions:  [],
    ...overrides,
  };
}

describe("ResumeAuthValidator — user checks", () => {
  beforeEach(() => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(MOCK_USER),
      }),
    });
    PermissionResolver.fromUser.mockReturnValue({ has: jest.fn().mockReturnValue(true) });
  });

  test("passes when user is active and permissions intact", async () => {
    const result = await ResumeAuthValidator.validate(makeTask());
    expect(result.ok).toBe(true);
  });

  test("fails when user not found", async () => {
    User.findById.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }) });
    const result = await ResumeAuthValidator.validate(makeTask());
    expect(result.ok).toBe(false);
    expect(result.code).toBe("USER_NOT_FOUND");
  });

  test("fails when user account is locked", async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ ...MOCK_USER, isLocked: true }) }),
    });
    const result = await ResumeAuthValidator.validate(makeTask());
    expect(result.ok).toBe(false);
    expect(result.code).toBe("USER_INACTIVE");
  });

  test("fails when institute has changed", async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue({ ...MOCK_USER, instituteName: "Other Institute" }) }),
    });
    const result = await ResumeAuthValidator.validate(makeTask({ institute_id: "Test Institute" }));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("INSTITUTE_CHANGED");
  });
});

describe("ResumeAuthValidator — confirmation checks", () => {
  beforeEach(() => {
    User.findById.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(MOCK_USER) }) });
    PermissionResolver.fromUser.mockReturnValue({ has: jest.fn().mockReturnValue(true) });
  });

  test("fails when task requires_confirmation but confirmation is missing", async () => {
    const result = await ResumeAuthValidator.validate(makeTask({
      requires_confirmation: true,
      confirmation_state:    { is_valid: false },
    }));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("CONFIRMATION_MISSING");
  });

  test("fails when confirmation has expired", async () => {
    const pastDate = new Date(Date.now() - 60000).toISOString(); // 1 min ago
    const result = await ResumeAuthValidator.validate(makeTask({
      requires_confirmation: true,
      confirmation_state:    {
        is_valid:     true,
        expires_at:   pastDate,
        confirmed_by: "user-123",
      },
    }));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("CONFIRMATION_EXPIRED");
  });

  test("passes when confirmation is valid and not expired", async () => {
    const futureDate = new Date(Date.now() + 3600000).toISOString(); // 1 hour from now
    const result = await ResumeAuthValidator.validate(makeTask({
      requires_confirmation: true,
      confirmation_state:    {
        is_valid:     true,
        expires_at:   futureDate,
        confirmed_by: "user-123",
      },
    }));
    expect(result.ok).toBe(true);
  });

  test("fails when confirmation was confirmed by a different user", async () => {
    const futureDate = new Date(Date.now() + 3600000).toISOString();
    const result = await ResumeAuthValidator.validate(makeTask({
      requires_confirmation: true,
      confirmation_state:    {
        is_valid:     true,
        expires_at:   futureDate,
        confirmed_by: "other-user",
      },
    }));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("CONFIRMATION_USER_MISMATCH");
  });
});

describe("ResumeAuthValidator — cross-user isolation", () => {
  test("task user_id and auth user_id are always compared", async () => {
    // This test verifies that the validator is passed the task with user_id
    // and that User.findById is called with that user_id (not any other)
    User.findById.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }) });

    const task = makeTask({ user_id: "user-456" });
    const result = await ResumeAuthValidator.validate(task);

    expect(User.findById).toHaveBeenCalledWith("user-456");
    expect(result.ok).toBe(false); // User not found
  });
});
