/**
 * tests/unit/agent/planner.test.js
 *
 * Step 3: Comprehensive tests for ExecutionPlan, PlanValidator, and PlanExecutor.
 */

"use strict";

const { randomUUID } = require("crypto");
const { ExecutionPlan, PlanStep, PLAN_STATUS, STEP_STATUS } = require("../../../agent/planner/ExecutionPlan");
const { PlanValidator, detectCycles } = require("../../../agent/planner/PlanValidator");
const { PlanExecutor } = require("../../../agent/planner/PlanExecutor");
const { globalAgentRegistry } = require("../../../agent/registry/AgentRegistry");
const { globalRegistry: toolRegistry } = require("../../../agent/registry/ToolRegistry");

describe("Agent Step 3: Planner and Execution Core", () => {

  describe("1. ExecutionPlan & State Machine", () => {
    it("T1: initializes correctly", () => {
      const plan = new ExecutionPlan({
        goal: "Test goal",
        complexity: "COMPLEX",
        steps: [{ type: "test", description: "test step" }]
      });
      expect(plan.status).toBe(PLAN_STATUS.CREATED);
      expect(plan.steps).toHaveLength(1);
      expect(plan.steps[0].status).toBe(STEP_STATUS.PENDING);
    });

    it("T2: enforces valid plan state transitions", () => {
      const plan = new ExecutionPlan({ goal: "Test" });
      plan.transitionTo(PLAN_STATUS.VALIDATING);
      plan.transitionTo(PLAN_STATUS.READY);
      expect(() => plan.transitionTo(PLAN_STATUS.CREATED)).toThrow(/Invalid plan transition/);
    });

    it("T3: skipPending marks PENDING/READY steps as SKIPPED", () => {
      const plan = new ExecutionPlan({
        goal: "Test",
        steps: [
          { type: "t1", description: "d1" },
          { type: "t2", description: "d2" }
        ]
      });
      plan.steps[0].status = STEP_STATUS.READY;
      plan.skipPending();
      expect(plan.steps[0].status).toBe(STEP_STATUS.SKIPPED);
      expect(plan.steps[1].status).toBe(STEP_STATUS.SKIPPED);
    });
  });

  describe("2. PlanValidator (Deterministic Checks)", () => {
    let mockContext;
    beforeEach(() => {
      mockContext = { capabilities: { canReadData: true, canWriteData: false } };
      toolRegistry._tools.clear();
      toolRegistry.register({
        name: "test_tool",
        description: "test",
        execute: async () => {}
      });
    });

    it("V1: passes a valid plan", () => {
      const plan = new ExecutionPlan({
        goal: "Valid",
        complexity: "COMPLEX",
        steps: [
          { stepId: "s1", type: "test", description: "A valid description", toolName: "test_tool" }
        ]
      });
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("V2: GRAPH-1: validates A->B->C linear dependencies", () => {
      const plan = new ExecutionPlan({
        goal: "Valid",
        complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "Step A" },
          { stepId: "B", type: "test", description: "Step B", dependsOn: ["A"] },
          { stepId: "C", type: "test", description: "Step C", dependsOn: ["B"] }
        ]
      });
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(true);
    });

    it("V3: GRAPH-2: rejects circular dependency A->B, B->A", () => {
      const plan = new ExecutionPlan({
        goal: "Cycle",
        complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "Step A", dependsOn: ["B"] },
          { stepId: "B", type: "test", description: "Step B", dependsOn: ["A"] }
        ]
      });
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes("Circular dependency"))).toBe(true);
    });

    it("V4: rejects missing step references", () => {
      const plan = new ExecutionPlan({
        goal: "Missing dep",
        complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "Step A", dependsOn: ["NONEXISTENT"] }
        ]
      });
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes("does not exist in the plan"))).toBe(true);
    });

    it("V5: issues warnings for unknown tools but keeps plan valid (handled at execution)", () => {
      const plan = new ExecutionPlan({
        goal: "Missing tool",
        complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "Step A", toolName: "missing_tool" }
        ]
      });
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(true);
      expect(result.warnings.some(w => w.includes("not registered"))).toBe(true);
    });

    it("V6: issues warnings for missing user capabilities", () => {
      const plan = new ExecutionPlan({
        goal: "Cap block",
        complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "Step A", requiredCapabilities: ["generate_autofill"] }
        ]
      });
      // Context has canWriteData = false, generate_autofill needs canWriteData
      const result = PlanValidator.validate(plan, mockContext);
      expect(result.valid).toBe(true);
      expect(result.warnings.some(w => w.includes("user lacks capability"))).toBe(true);
    });
  });

  describe("3. PlanExecutor", () => {
    let mockContext, emitter;

    beforeEach(() => {
      mockContext = {
        capabilities: { canReadData: true },
        _permissionResolver: {
          canExecuteAtRisk: () => true,
          role: "faculty"
        }
      };
      emitter = { emit: jest.fn() };
      toolRegistry._tools.clear();
    });

    it("E1: ORCH-1: Executes A, B(depends A), C(independent) in correct order", async () => {
      const executionOrder = [];
      toolRegistry.register({
        name: "tool_a", description: "a", execute: async () => { executionOrder.push("A"); return { ok: true }; }
      });
      toolRegistry.register({
        name: "tool_b", description: "b", execute: async () => { executionOrder.push("B"); return { ok: true }; }
      });
      toolRegistry.register({
        name: "tool_c", description: "c", execute: async () => { executionOrder.push("C"); return { ok: true }; }
      });

      const plan = new ExecutionPlan({
        goal: "Order", complexity: "COMPLEX",
        steps: [
          { stepId: "B", type: "test", description: "B", toolName: "tool_b", dependsOn: ["A"] },
          { stepId: "A", type: "test", description: "A", toolName: "tool_a" },
          { stepId: "C", type: "test", description: "C", toolName: "tool_c" }
        ]
      });

      const result = await PlanExecutor.execute(plan, mockContext, emitter);
      expect(result.blockedCount).toBe(0);
      expect(executionOrder.indexOf("A")).toBeLessThan(executionOrder.indexOf("B"));
      expect(plan.status).toBe(PLAN_STATUS.COMPLETED);
    });

    it("E2: Blocks steps with unregistered tools", async () => {
      const plan = new ExecutionPlan({
        goal: "Block", complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "A", toolName: "missing_tool" }
        ]
      });
      const result = await PlanExecutor.execute(plan, mockContext, emitter);
      expect(result.blockedCount).toBe(1);
      expect(plan.steps[0].status).toBe(STEP_STATUS.BLOCKED);
    });

    it("E3: Propagates BLOCKED state to dependents", async () => {
      const plan = new ExecutionPlan({
        goal: "Propagate", complexity: "COMPLEX",
        steps: [
          { stepId: "A", type: "test", description: "A", toolName: "missing_tool" },
          { stepId: "B", type: "test", description: "B", dependsOn: ["A"] }
        ]
      });
      const result = await PlanExecutor.execute(plan, mockContext, emitter);
      expect(result.blockedCount).toBe(2);
      expect(plan.steps[0].status).toBe(STEP_STATUS.BLOCKED);
      expect(plan.steps[1].status).toBe(STEP_STATUS.BLOCKED);
    });

    it("E4: Stops execution at requires_confirmation (WAITING)", async () => {
      const plan = new ExecutionPlan({
        goal: "Wait", complexity: "CRITICAL",
        requiresConfirmation: true,
        steps: [
          { stepId: "A", type: "test", description: "A" }
        ]
      });
      const result = await PlanExecutor.execute(plan, mockContext, emitter);
      expect(result.stopReason).toBe("WAITING_FOR_CONFIRMATION");
      expect(plan.status).toBe(PLAN_STATUS.WAITING);
      expect(plan.steps[0].status).toBe(STEP_STATUS.WAITING);
    });
  });
});
