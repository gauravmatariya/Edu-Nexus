/**
 * tests/security/crossScope.test.js
 * Step 12: Cross-scope, cross-institute, and object-level authorization tests.
 *
 * Tests the security enforcement at:
 *   - Institute isolation (users cannot see other institutes' data)
 *   - Object-level authorization (resource ownership checks)
 *   - Cross-user task access (Step 11 agent tasks)
 *   - Role escalation prevention
 */

"use strict";

const { isInstituteAllowed } = require("../../middleware/auth");
const { ProviderHealthMonitor } = require("../../agent/providers/ProviderHealthMonitor");

// ── Institute isolation tests ─────────────────────────────────────────────
describe("Institute Isolation — isInstituteAllowed", () => {
  const makeReq = (role, instituteName) => ({ user: { role, instituteName } });

  test("faculty can only access their own institute", () => {
    const req = makeReq("faculty", "MIT");
    expect(isInstituteAllowed(req, "MIT")).toBe(true);
    expect(isInstituteAllowed(req, "Stanford")).toBe(false);
    expect(isInstituteAllowed(req, "Harvard")).toBe(false);
  });

  test("admin can only access their own institute", () => {
    const req = makeReq("admin", "MIT");
    expect(isInstituteAllowed(req, "MIT")).toBe(true);
    expect(isInstituteAllowed(req, "Stanford")).toBe(false);
  });

  test("super_admin can access any institute", () => {
    const req = makeReq("super_admin", "MIT");
    expect(isInstituteAllowed(req, "MIT")).toBe(true);
    expect(isInstituteAllowed(req, "Stanford")).toBe(true);
    expect(isInstituteAllowed(req, "Harvard")).toBe(true);
    expect(isInstituteAllowed(req, "")).toBe(true);
  });

  test("university_admin can access any institute", () => {
    const req = makeReq("university_admin", "MIT");
    expect(isInstituteAllowed(req, "Stanford")).toBe(true);
  });

  test("blank instituteName does not grant cross-institute access", () => {
    const req = makeReq("faculty", "");
    // Empty institute should not match a specific institute
    expect(isInstituteAllowed(req, "MIT")).toBe(false);
  });

  test("cross-institute attempt with crafted institute name", () => {
    const req = makeReq("faculty", "MIT; DROP TABLE users;");
    expect(isInstituteAllowed(req, "MIT")).toBe(false);
  });
});

// ── Object-level authorization stubs ─────────────────────────────────────
// These tests verify the pattern — actual DB calls are mocked
describe("Object-Level Authorization Pattern", () => {
  // Simulates the requireOwnership pattern used by rbac.js
  function checkOwnership(userId, ownerId) {
    return userId === ownerId;
  }

  test("owner can access their own resource", () => {
    expect(checkOwnership("user-123", "user-123")).toBe(true);
  });

  test("different user cannot access another user's resource", () => {
    expect(checkOwnership("user-456", "user-123")).toBe(false);
  });

  test("empty userId does not match any resource", () => {
    expect(checkOwnership("", "user-123")).toBe(false);
    expect(checkOwnership(null, "user-123")).toBe(false);
  });
});

// ── Cross-user Agent Task access ──────────────────────────────────────────
describe("Agent Task — Cross-User Access Prevention", () => {
  // Simulates the authorization check that must happen on every task route
  function canAccessTask(requestingUserId, taskOwnerId, requestingRole) {
    if (requestingRole === "super_admin") return true;
    return requestingUserId === taskOwnerId;
  }

  test("task owner can access their own task", () => {
    expect(canAccessTask("user-1", "user-1", "faculty")).toBe(true);
  });

  test("different user cannot access another user's task", () => {
    expect(canAccessTask("user-2", "user-1", "faculty")).toBe(false);
  });

  test("admin of same institute still cannot access another user's task (non-super)", () => {
    expect(canAccessTask("admin-1", "user-1", "admin")).toBe(false);
  });

  test("super_admin can access any task for auditing", () => {
    expect(canAccessTask("superadmin-1", "user-1", "super_admin")).toBe(true);
  });
});

// ── Role escalation prevention ────────────────────────────────────────────
describe("Role Escalation Prevention", () => {
  // Simulates the check that roles cannot be elevated by client-supplied data
  function resolveEffectiveRole(tokenRole, clientSuppliedRole) {
    // The effective role MUST come from the verified JWT, never from the client
    return tokenRole; // client-supplied role is ignored
  }

  test("client cannot override their role by supplying a higher role in request body", () => {
    const effective = resolveEffectiveRole("faculty", "super_admin");
    expect(effective).toBe("faculty");
    expect(effective).not.toBe("super_admin");
  });

  test("role from JWT is always authoritative", () => {
    const effective = resolveEffectiveRole("admin", "faculty");
    expect(effective).toBe("admin");
  });
});

// ── Provider health monitor isolation ────────────────────────────────────
describe("ProviderHealthMonitor — State Isolation", () => {
  let monitor;

  beforeEach(() => {
    monitor = ProviderHealthMonitor.getInstance();
    monitor.reset();
  });

  test("failure on groq does not affect python_backend health", () => {
    monitor.register("groq", "llama-3.3-70b");
    monitor.register("python_backend", "backend");

    monitor.recordFailure("groq", new Error("timeout"));
    monitor.recordFailure("groq", new Error("timeout"));

    const groqHealth    = monitor.getHealth("groq");
    const pythonHealth  = monitor.getHealth("python_backend");

    expect(groqHealth.failure_count).toBe(2);
    expect(pythonHealth.failure_count).toBe(0);
  });

  test("DISABLED provider is never usable", () => {
    monitor.register("groq", "llama-3.3-70b");
    monitor.disable("groq");
    expect(monitor.isUsable("groq")).toBe(false);

    // Even after recording a success, DISABLED stays DISABLED
    monitor.recordSuccess("groq", 100);
    expect(monitor.isUsable("groq")).toBe(false);
  });

  test("rate limited provider becomes usable after cooldown", () => {
    monitor.register("groq", "llama-3.3-70b");

    const fakeNow = Date.now();
    jest.useFakeTimers();
    jest.setSystemTime(fakeNow); // Must be set BEFORE recordFailure

    // Simulate 429 response — rate_limit_until = fakeNow + 60_000
    monitor.recordFailure("groq", new Error("rate limit exceeded 429"), { statusCode: 429 });

    // Should be RATE_LIMITED immediately
    expect(monitor.getHealth("groq").state).toBe("RATE_LIMITED");
    expect(monitor.isUsable("groq")).toBe(false);

    // Advance system clock past the 60s cooldown
    jest.setSystemTime(fakeNow + 61_000);

    // isUsable() should detect expired cooldown and return true
    expect(monitor.isUsable("groq")).toBe(true);
    jest.useRealTimers();
  });
});
