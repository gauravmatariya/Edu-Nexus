/**
 * tests/unit/agent/agentRuntime.test.js
 *
 * Unit tests for the Agent Runtime Foundation (Step 1).
 *
 * 10 acceptance-criteria test scenarios:
 *   1.  Unauthenticated request → auth error result
 *   2.  Authenticated user → context.user.id matches
 *   3.  AgentContext sanitizes client input (no injection)
 *   4.  "hello" → SIMPLE complexity, no planner
 *   5.  Intent classification deterministic rules
 *   6.  PermissionResolver — role baseline permissions
 *   7.  Tool execution — permission denied for unauthorized tool
 *   8.  AgentSession — step limit enforcement
 *   9.  AgentResult backward-compat response shape
 *   10. ConversationMemory — user isolation (User A can't load User B)
 */

"use strict";

// ── Mocks ──────────────────────────────────────────────────────────────────

// Mock mongoose to avoid needing a real DB connection in unit tests
jest.mock("../../../models/AgentSession", () => {
  const sessions = new Map();

  const mockModel = {
    findOwned: jest.fn(async (conversationId, userId) => {
      const key = `${userId}:${conversationId}`;
      return sessions.get(key) || null;
    }),
    getOrCreate: jest.fn(async (conversationId, userContext) => {
      const { id: userId, role, instituteId } = userContext;
      const { randomUUID } = require("crypto");
      const convId = conversationId || randomUUID();
      const key    = `${userId}:${convId}`;

      if (!sessions.has(key)) {
        const session = {
          userId,
          role,
          instituteId:    instituteId || "",
          conversationId: convId,
          messages:       [],
          summary:        null,
          appendMessage:  function(role, content) {
            this.messages.push({ role, content, timestamp: new Date() });
            return this;
          },
          getRecentMessages: function(limit = 20) {
            return this.messages.slice(-limit);
          },
          save: jest.fn(async () => {}),
        };
        sessions.set(key, session);
      }
      return sessions.get(key);
    }),
  };

  mockModel._sessions = sessions;
  return mockModel;
});

// Mock logger to suppress output during tests
jest.mock("../../../utils/logger", () => ({
  info:  jest.fn(),
  warn:  jest.fn(),
  error: jest.fn(),
}));

// Mock metrics
jest.mock("../../../config/metrics", () => ({
  inc: jest.fn(),
}));

// Mock circuitBreaker.fire = direct pass-through
jest.mock("../../../utils/circuitBreaker", () => ({
  getBreaker: jest.fn(() => ({
    fire:  async (fn) => fn(),
    state: "CLOSED",
  })),
  getAllBreakerStates: jest.fn(() => ({})),
}));

// Mock PythonBackendProvider to avoid real HTTP calls
jest.mock("../../../agent/providers/PythonBackendProvider", () => ({
  PythonBackendProvider: jest.fn().mockImplementation(() => ({
    name:         "python_backend",
    model:        "default",
    timeout:      30000,
    capabilities: { generate: true },
    generate: jest.fn(async () => ({
      text:      "Hello! How can I help you today?",
      sessionId: null,
      sources:   [],
      model:     "mock-model",
      provider:  "python_backend",
    })),
    healthCheck: jest.fn(async () => false),
  })),
}));

// Mock GroqDirectProvider
jest.mock("../../../agent/providers/GroqDirectProvider", () => ({
  GroqDirectProvider: jest.fn().mockImplementation(() => ({
    name:         "groq",
    model:        "llama-3.3-70b-versatile",
    timeout:      30000,
    capabilities: { generate: true, generateStructured: true },
    generate: jest.fn(async () => ({
      text:    "I am EduNexus Copilot. How can I assist?",
      sources: [],
      model:   "llama-3.3-70b-versatile",
      provider: "groq",
    })),
    generateStructured: jest.fn(async () => ({
      data: {
        intent:               "GENERAL_CHAT",
        complexity:           "SIMPLE",
        confidence:           0.95,
        requiresTools:        false,
        requiresConfirmation: false,
      },
      text: "{}",
    })),
    healthCheck: jest.fn(async () => true),
  })),
}));

// ── Imports ───────────────────────────────────────────────────────────────
const { AgentContext }       = require("../../../agent/runtime/AgentContext");
const { AgentResult }        = require("../../../agent/runtime/AgentResult");
const { AgentSession, TASK_STATES } = require("../../../agent/runtime/AgentSession");
const { AgentErrors }        = require("../../../agent/errors/AgentErrors");
const { PermissionResolver, PERMISSIONS, RISK_LEVELS } = require("../../../agent/permissions/PermissionResolver");
const { IntentClassifier, INTENTS, COMPLEXITY } = require("../../../agent/intent/IntentClassifier");
const { TaskPlanner }        = require("../../../agent/planner/TaskPlanner");
const { ConversationMemory } = require("../../../agent/memory/ConversationMemory");
const { ToolRegistry }       = require("../../../agent/registry/ToolRegistry");
const { AgentRuntime }       = require("../../../agent/runtime/AgentRuntime");

// ── Mock Request Helpers ──────────────────────────────────────────────────
function mockReq(overrides = {}) {
  return {
    user: {
      userId:       "user-123",
      _id:          "user-123",
      role:         "faculty",
      instituteName:"test-institute",
      username:     "testuser",
      department:   "CS",
      sessionId:    "sess-abc",
      permissions:  [],
      ...overrides.user,
    },
    body: {
      message:     "hello",
      sessionId:   null,
      ...overrides.body,
    },
    headers: {},
    ...overrides,
  };
}

// ── Test Suites ───────────────────────────────────────────────────────────

describe("1. AgentRuntime — Unauthenticated request returns auth error", () => {
  test("returns auth failure result (not throws) when req.user missing", async () => {
    const req = { user: null, body: { message: "hello" }, headers: {} };
    const result = await AgentRuntime.handleRequest(req);

    expect(result.success).toBe(false);
    expect(result.errorCode).toMatch(/AUTH|INTERNAL/);
  });
});

describe("2. AgentContext — User identity from server-side auth", () => {
  test("context.user.id matches req.user.userId", () => {
    const req = mockReq();
    const ctx = AgentContext.fromRequest(req);

    expect(ctx.user.id).toBe("user-123");
    expect(ctx.user.role).toBe("faculty");
    expect(ctx.user.instituteId).toBe("test-institute");
  });

  test("requestId and sessionId are auto-generated", () => {
    const req = mockReq();
    const ctx = AgentContext.fromRequest(req);

    expect(typeof ctx.requestId).toBe("string");
    expect(ctx.requestId.length).toBeGreaterThan(10);
  });
});

describe("3. AgentContext — Client input sanitization", () => {
  test("location context is accepted as hints", () => {
    const req = mockReq({
      body: {
        message:       "test",
        locationContext: { page: "Dashboard", moduleId: "mod-1" },
      },
    });
    const ctx = AgentContext.fromRequest(req);

    expect(ctx.location.page).toBe("Dashboard");
    expect(ctx.location.moduleId).toBe("mod-1");
  });

  test("long strings in location are truncated to 500 chars", () => {
    const longString = "A".repeat(1000);
    const req = mockReq({ body: { message: "test", locationContext: { page: longString } } });
    const ctx = AgentContext.fromRequest(req);

    expect(ctx.location.page.length).toBeLessThanOrEqual(500);
  });

  test("capabilities are derived from role, not client input", () => {
    const req = mockReq({ user: { userId: "u1", role: "student", instituteName: "inst" } });
    const ctx = AgentContext.fromRequest(req);

    // Students cannot write data
    expect(ctx.capabilities.canWriteData).toBe(false);
    expect(ctx.capabilities.canReadData).toBe(false);  // students can't read in general data context
  });
});

describe("4. Intent Classification — SIMPLE path (no LLM)", () => {
  test('"hello" → GENERAL_CHAT, SIMPLE, no tools', async () => {
    const result = await IntentClassifier.classify("hello");

    expect(result.intent).toBe(INTENTS.GENERAL_CHAT);
    expect(result.complexity).toBe(COMPLEXITY.SIMPLE);
    expect(result.requiresTools).toBe(false);
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  test('"hi" → SIMPLE', async () => {
    const result = await IntentClassifier.classify("hi");
    expect(result.complexity).toBe(COMPLEXITY.SIMPLE);
  });

  test('"namaste" → SIMPLE', async () => {
    const result = await IntentClassifier.classify("namaste");
    expect(result.complexity).toBe(COMPLEXITY.SIMPLE);
  });

  test("Short message (< 20 chars) → SIMPLE", async () => {
    const result = await IntentClassifier.classify("ok thanks");
    expect(result.complexity).toBe(COMPLEXITY.SIMPLE);
  });
});

describe("5. Intent Classification — CRITICAL path (credential detection)", () => {
  test("password change request → CRITICAL complexity", async () => {
    const result = await IntentClassifier.classify("change my password to 1234");

    expect(result.complexity).toBe(COMPLEXITY.CRITICAL);
    expect(result.requiresConfirmation).toBe(true);
  });

  test("delete all data → CRITICAL", async () => {
    const result = await IntentClassifier.classify("delete all database records");
    expect(result.complexity).toBe(COMPLEXITY.CRITICAL);
  });
});

describe("6. PermissionResolver — Role baseline permissions", () => {
  test("student cannot write data", () => {
    const resolver = PermissionResolver.fromUser({
      userId: "u1", role: "student", permissions: [],
    });

    expect(resolver.has(PERMISSIONS.MODULE_READ)).toBe(true);
    expect(resolver.has(PERMISSIONS.MODULE_WRITE)).toBe(false);
    expect(resolver.has(PERMISSIONS.DATA_MANAGER_WRITE)).toBe(false);
  });

  test("institute_admin has full data access", () => {
    const resolver = PermissionResolver.fromUser({
      userId: "u2", role: "institute_admin", permissions: [],
    });

    expect(resolver.has(PERMISSIONS.DATA_MANAGER_WRITE)).toBe(true);
    expect(resolver.has(PERMISSIONS.USER_WRITE)).toBe(true);
  });

  test("CREDENTIAL_CHANGE is never auto-granted even to super_admin", () => {
    const resolver = PermissionResolver.fromUser({
      userId: "u3", role: "super_admin", permissions: [],
    });

    expect(resolver.has(PERMISSIONS.CREDENTIAL_CHANGE)).toBe(false);
  });

  test("security_sensitive risk level is blocked for all roles", () => {
    const resolver = PermissionResolver.fromUser({
      userId: "u4", role: "super_admin", permissions: [],
    });

    expect(resolver.canExecuteAtRisk(RISK_LEVELS.SECURITY_SENSITIVE)).toBe(false);
  });
});

describe("7. ToolRegistry — Permission enforcement on tool execution", () => {
  test("executing tool without required permission throws PERMISSION_DENIED", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name:        "test_write_tool",
      description: "A write tool",
      permissions: [PERMISSIONS.DATA_MANAGER_WRITE],
      riskLevel:   RISK_LEVELS.WRITE,
      execute:     async () => ({ ok: true }),
    });

    const resolver = PermissionResolver.fromUser({
      userId: "student1", role: "student", permissions: [],
    });

    await expect(
      registry.execute("test_write_tool", {}, {}, resolver, null)
    ).rejects.toMatchObject({
      isAgentError: true,
      code:         "PERMISSION_DENIED",
    });
  });

  test("foundation tool get_current_user_context works for any authenticated user", async () => {
    const { globalRegistry } = require("../../../agent/registry/ToolRegistry");

    const context = {
      user: { id: "u1", role: "student", instituteId: "inst", departmentId: "CS" },
      location: { page: "Dashboard" },
      capabilities: { canReadData: false, canWriteData: false, canGenerateFiles: false, canViewAnalytics: false },
    };
    const resolver = PermissionResolver.fromUser({
      userId: "u1", role: "student", permissions: [],
    });
    const session = new AgentSession("req-1", null);

    const result = await globalRegistry.execute(
      "get_current_user_context", {}, context, resolver, session
    );

    expect(result.userId).toBe("u1");
    expect(result.role).toBe("student");
    expect(result).not.toHaveProperty("password");
    expect(result).not.toHaveProperty("apiKey");
  });
});

describe("8. AgentSession — Limit enforcement", () => {
  test("exceeding maxSteps throws AGENT_LIMIT_REACHED", () => {
    const session = new AgentSession("req-1", null, { maxSteps: 2 });

    session.incrementStep(); // 1
    session.incrementStep(); // 2

    expect(() => session.incrementStep()).toThrow(); // 3 > 2
  });

  test("exceeding maxToolCalls throws AGENT_TOOL_CALL_LIMIT", () => {
    const session = new AgentSession("req-2", null, { maxToolCalls: 1 });

    session.incrementToolCall(); // 1

    expect(() => session.incrementToolCall()).toThrow(); // 2 > 1
  });

  test("state machine rejects invalid transitions", () => {
    const session = new AgentSession("req-3", null);

    expect(() => session.transition(TASK_STATES.COMPLETED)).toThrow(); // CREATED → COMPLETED not valid
  });

  test("valid transition: CREATED → UNDERSTANDING → EXECUTING → COMPLETED", () => {
    const session = new AgentSession("req-4", null);

    session.transition(TASK_STATES.UNDERSTANDING);
    session.transition(TASK_STATES.EXECUTING);
    session.transition(TASK_STATES.COMPLETED);

    expect(session.status).toBe(TASK_STATES.COMPLETED);
  });
});

describe("9. AgentResult — Backward-compatible response shape", () => {
  test("success result has message.content and session_id", () => {
    const result = AgentResult.success("Test answer", {
      requestId:      "req-1",
      conversationId: "conv-1",
      sources:        [],
      metrics:        { durationMs: 100, provider: "groq", model: "llama" },
    });

    const response = result.toBackwardCompatResponse();

    expect(response.message.content).toBe("Test answer");
    expect(response.session_id).toBe("conv-1");
    expect(response.response).toBe("Test answer");  // Fallback field
    expect(response._agent.requestId).toBe("req-1");
  });

  test("failure result has success: false and error message", () => {
    const result = AgentResult.failure(
      "AI_PROVIDER_UNAVAILABLE",
      "The AI service is temporarily unavailable."
    );

    const response = result.toBackwardCompatResponse();

    expect(response.success).toBe(false);
    expect(response.error).toBeTruthy();
    expect(response.code).toBe("AI_PROVIDER_UNAVAILABLE");
  });

  test("AgentErrors.wrap() converts unknown errors correctly", () => {
    const err = new Error("ECONNREFUSED");
    err.code  = "ECONNREFUSED";

    const agentErr = AgentErrors.wrap(err);

    expect(agentErr.isAgentError).toBe(true);
    expect(agentErr.code).toBe("AI_PROVIDER_UNAVAILABLE");
    expect(agentErr.userMessage).not.toContain("ECONNREFUSED"); // Safe user message
  });
});

describe("10. ConversationMemory — User isolation (cross-user access denied)", () => {
  test("User B cannot retrieve User A's session by conversationId", async () => {
    // Create a session for User A
    const userA = { id: "userA", role: "faculty", instituteId: "inst-1" };
    const { conversationId } = await ConversationMemory.load(null, userA);

    // Append a message as User A
    await ConversationMemory.appendMessage(
      conversationId, "userA", "user", "Secret message from A"
    );

    // User B tries to read User A's messages
    const messages = await ConversationMemory.getRecentMessages(
      conversationId, "userB" // Different userId
    );

    // Must return empty — findOwned will fail because userId doesn't match
    expect(messages).toEqual([]);
  });

  test("User A's conversation is accessible by User A", async () => {
    const userA = { id: "userA-2", role: "admin", instituteId: "inst-1" };
    const { conversationId } = await ConversationMemory.load(null, userA);

    await ConversationMemory.appendMessage(
      conversationId, "userA-2", "user", "A's own message"
    );

    const messages = await ConversationMemory.getRecentMessages(
      conversationId, "userA-2"
    );

    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0].content).toBe("A's own message");
  });
});
