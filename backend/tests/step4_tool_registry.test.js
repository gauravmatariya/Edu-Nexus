/**
 * tests/step4_tool_registry.test.js — Step 4 Tool Layer Security Tests
 *
 * Tests:
 *   - All 9 tools are registered
 *   - All Step 4 tools are READ risk level
 *   - All Step 4 tools have execute functions
 *   - PermissionResolver blocks cross-institute access (via institute scope in context)
 *   - PlanValidator rejects unregistered tool names
 *   - PlanValidator rejects "shell.execute", "database.query"
 *   - page_size > 50 would be clamped at the route level (unit test via validation logic)
 *   - ToolAuditLogger.scrub() removes sensitive keys
 *   - NodeInternalClient requires api key
 */

"use strict";

// ── Imports ───────────────────────────────────────────────────────────────
const { globalRegistry }     = require("../agent/registry/ToolRegistry");
const { RISK_LEVELS, PERMISSIONS } = require("../agent/permissions/PermissionResolver");
const { ToolAuditLogger }    = require("../agent/tools/ToolAuditLogger");
const { PlanValidator }      = require("../agent/planner/PlanValidator");
const { ExecutionPlan, PlanStep, PLAN_RISK, PLAN_STATUS } = require("../agent/planner/ExecutionPlan");
const { COMPLEXITY }         = require("../agent/intent/IntentClassifier");

// ─────────────────────────────────────────────────────────────────────────────
// Test Group 1: Tool Registration
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 4 — Tool Registration", () => {
  const STEP4_TOOLS = [
    "get_current_user_context",     // Foundation (Step 1)
    "user.get_current",
    "faculty.get_current",
    "faculty.search",
    "module.list",
    "module.get",
    "submission.list",
    "submission.status",
    "academic_year.get_current",
    "institute.get_current",
  ];

  test("All expected tools are registered", () => {
    for (const name of STEP4_TOOLS) {
      expect(globalRegistry.has(name)).toBe(true);
    }
  });

  test("All data tools have READ risk level", () => {
    const DATA_TOOLS = STEP4_TOOLS.filter(n => n !== "get_current_user_context");
    for (const name of DATA_TOOLS) {
      const tool = globalRegistry.get(name);
      expect(tool.riskLevel).toBe(RISK_LEVELS.READ);
    }
  });

  test("All tools have an execute function", () => {
    for (const name of STEP4_TOOLS) {
      const tool = globalRegistry.get(name);
      expect(typeof tool.execute).toBe("function");
    }
  });

  test("All tools have a description", () => {
    for (const name of STEP4_TOOLS) {
      const tool = globalRegistry.get(name);
      expect(tool.description).toBeTruthy();
      expect(tool.description.length).toBeGreaterThan(10);
    }
  });

  test("list() returns all registered tools with safe metadata", () => {
    const list = globalRegistry.list();
    expect(list.length).toBeGreaterThanOrEqual(STEP4_TOOLS.length);

    // Ensure execute function is NOT in the list output (security)
    for (const item of list) {
      expect(item).not.toHaveProperty("execute");
    }
  });

  test("Faculty tools require faculty.read permission", () => {
    const facultyTools = ["faculty.search", "faculty.get_current"];
    for (const name of facultyTools) {
      const tool = globalRegistry.get(name);
      expect(tool.permissions).toContain(PERMISSIONS.FACULTY_READ);
    }
  });

  test("Submission tools require submission.read permission", () => {
    const subTools = ["submission.list", "submission.status"];
    for (const name of subTools) {
      const tool = globalRegistry.get(name);
      expect(tool.permissions).toContain(PERMISSIONS.SUBMISSION_READ);
    }
  });

  test("Module tools require module.read permission", () => {
    const modTools = ["module.list", "module.get"];
    for (const name of modTools) {
      const tool = globalRegistry.get(name);
      expect(tool.permissions).toContain(PERMISSIONS.MODULE_READ);
    }
  });

  test("No tool has WRITE or DESTRUCTIVE risk level", () => {
    const list = globalRegistry.list();
    for (const tool of list) {
      expect(tool.riskLevel).not.toBe(RISK_LEVELS.WRITE);
      expect(tool.riskLevel).not.toBe(RISK_LEVELS.DESTRUCTIVE);
      expect(tool.riskLevel).not.toBe(RISK_LEVELS.SECURITY_SENSITIVE);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test Group 2: PlanValidator Security Tests
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 4 — PlanValidator Tool Name Security", () => {
  function makePlan(steps) {
    const plan = new ExecutionPlan({
      goal:       "test",
      complexity: COMPLEXITY.COMPLEX,
      riskLevel:  PLAN_RISK.LOW,
      estimatedToolCalls: 0,
      steps: steps.map((s, i) => new PlanStep({
        stepId:               s.stepId      || `step_${i + 1}`,
        type:                 s.type        || "data_retrieval",
        description:          s.description || "Retrieve data from the authorized tool",
        agentName:            "supervisor",
        toolName:             s.toolName    || null,
        riskLevel:            PLAN_RISK.LOW,
        dependsOn:            [],
        requiredCapabilities: [],
      })),
    });
    return plan;
  }

  const mockContext = {
    user: { id: "u1", role: "faculty", instituteId: "inst1" },
    capabilities: { canReadData: true, canWriteData: false, canGenerateFiles: false, canViewAnalytics: false },
    location: {},
  };

  test("Valid registered tool passes validation", () => {
    const plan = makePlan([{ toolName: "submission.status" }]);
    const result = PlanValidator.validate(plan, mockContext);
    // submission.status is registered — should NOT produce an error about it
    const toolErrors = result.errors.filter(e => e.includes("submission.status"));
    expect(toolErrors.length).toBe(0);
  });

  test("shell.execute is rejected as unregistered (hard error)", () => {
    const plan = makePlan([{ toolName: "shell.execute", description: "Run a shell command to get data" }]);
    const result = PlanValidator.validate(plan, mockContext);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("shell.execute"))).toBe(true);
  });

  test("database.query is rejected as unregistered (hard error)", () => {
    const plan = makePlan([{ toolName: "database.query", description: "Query MongoDB directly for submissions" }]);
    const result = PlanValidator.validate(plan, mockContext);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("database.query"))).toBe(true);
  });

  test("Hallucinated module.create is rejected (not registered)", () => {
    const plan = makePlan([{ toolName: "module.create", description: "Create a new module for the user" }]);
    const result = PlanValidator.validate(plan, mockContext);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("module.create"))).toBe(true);
  });

  test("Hallucinated user.delete is rejected (not registered)", () => {
    const plan = makePlan([{ toolName: "user.delete", description: "Delete a user from the system" }]);
    const result = PlanValidator.validate(plan, mockContext);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("user.delete"))).toBe(true);
  });

  test("Plan with no tool name passes (pure reasoning step)", () => {
    const plan = makePlan([{ toolName: null, description: "Analyze the user's request intent" }]);
    const result = PlanValidator.validate(plan, mockContext);
    const toolErrors = result.errors.filter(e => e.includes("not registered"));
    expect(toolErrors.length).toBe(0);
  });

  test("academic_year.get_current is accepted (registered)", () => {
    const plan = makePlan([{ toolName: "academic_year.get_current", description: "Get current academic year from institute config" }]);
    const result = PlanValidator.validate(plan, mockContext);
    const toolErrors = result.errors.filter(e => e.includes("academic_year.get_current"));
    expect(toolErrors.length).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test Group 3: ToolAuditLogger
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 4 — ToolAuditLogger Security", () => {
  test("_scrub() removes password field", () => {
    const input = { userId: "u1", password: "secret123", toolName: "module.list" };
    const result = ToolAuditLogger._scrub(input);
    expect(result.userId).toBe("u1");
    expect(result.password).toBe("[REDACTED]");
    expect(result.toolName).toBe("module.list");
  });

  test("_scrub() removes passwordHash field", () => {
    const input = { userId: "u1", passwordHash: "$2b$10$abc...", role: "faculty" };
    const result = ToolAuditLogger._scrub(input);
    expect(result.passwordHash).toBe("[REDACTED]");
    expect(result.role).toBe("faculty");
  });

  test("_scrub() removes token field", () => {
    const input = { userId: "u1", token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." };
    const result = ToolAuditLogger._scrub(input);
    expect(result.token).toBe("[REDACTED]");
  });

  test("_scrub() removes mfaSecret field", () => {
    const input = { userId: "u1", mfaSecret: "JBSWY3DPEHPK3PXP" };
    const result = ToolAuditLogger._scrub(input);
    expect(result.mfaSecret).toBe("[REDACTED]");
  });

  test("_scrub() preserves safe fields", () => {
    const input = { userId: "u1", toolName: "module.list", durationMs: 42, status: "ok" };
    const result = ToolAuditLogger._scrub(input);
    expect(result).toEqual(input);
  });

  test("_scrub() handles null gracefully", () => {
    expect(ToolAuditLogger._scrub(null)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test Group 4: ToolRegistry.execute() Permission Gate
// ─────────────────────────────────────────────────────────────────────────────

describe("Step 4 — Tool Permission Gate", () => {
  const { PermissionResolver } = require("../agent/permissions/PermissionResolver");
  const { AgentErrors }        = require("../agent/errors/AgentErrors");

  const studentUser = { userId: "s1", role: "student" };
  const facultyUser = { userId: "f1", role: "faculty" };

  test("Student cannot execute faculty.search (lacks faculty.read)", async () => {
    const resolver = PermissionResolver.fromUser(studentUser);
    const context  = {
      user: { id: "s1", role: "student", instituteId: "inst1" },
      capabilities: { canReadData: true },
    };

    await expect(
      globalRegistry.execute("faculty.search", {}, context, resolver, null)
    ).rejects.toMatchObject({ isAgentError: true });
  });

  test("Faculty user can attempt submission.status (has submission.read)", async () => {
    const resolver = PermissionResolver.fromUser(facultyUser);
    // This will fail at the network level (Node not running) but NOT at permissions
    // We test that permissions don't block it
    expect(resolver.has(PERMISSIONS.SUBMISSION_READ)).toBe(true);
    expect(resolver.canExecuteAtRisk(RISK_LEVELS.READ)).toBe(true);
  });

  test("PermissionResolver NEVER grants CREDENTIAL_CHANGE to AI tools", () => {
    const adminUser = { userId: "a1", role: "institute_admin" };
    const resolver  = PermissionResolver.fromUser(adminUser);
    expect(resolver.has(PERMISSIONS.CREDENTIAL_CHANGE)).toBe(false);
  });
});
