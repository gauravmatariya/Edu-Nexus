/**
 * tests/unit/agent/contextBuilder.test.js
 *
 * Step 2 acceptance criteria test suite.
 * 15 scenarios covering: user isolation, role/permission spoofing, 
 * context status, missing context, conflict detection, and security.
 *
 * Run: npx jest tests/unit/agent/contextBuilder.test.js --verbose
 */

"use strict";

const { ContextBuilder, CONTEXT_STATUS, CONTEXT_SOURCE } = require("../../../agent/context/ContextBuilder");
const { ContextConflictDetector, CONFLICT_TYPES }        = require("../../../agent/context/ContextConflictDetector");
const { SystemPromptBuilder }                             = require("../../../agent/context/SystemPromptBuilder");

// ── Helper: build a fake Express request ─────────────────────────────────
function makeReq({ userId = "user-001", role = "faculty", instituteName = "UVPCE",
                   department = "CS", permissions = [], body = {} } = {}) {
  return {
    user: { userId, _id: "mongo-001", role, instituteName, department, permissions, sessionId: "sess-abc" },
    body: { message: "hello", ...body },
    headers: {},
    ip: "127.0.0.1",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
describe("ContextBuilder — Step 2 Security & Context Tests", () => {

  // ── Test 1: Faculty A context ───────────────────────────────────────────
  test("1. Faculty A has correct user identity from JWT", () => {
    const req = makeReq({ userId: "faculty-a", role: "faculty", instituteName: "UVPCE" });
    const ctx = ContextBuilder.build(req);

    expect(ctx.user.id).toBe("faculty-a");
    expect(ctx.user.role).toBe("faculty");
    expect(ctx.user.instituteId).toBe("UVPCE");
    expect(ctx.contextStatus.userId).toBe(CONTEXT_STATUS.KNOWN);
    expect(ctx.contextStatus.role).toBe(CONTEXT_STATUS.KNOWN);
  });

  // ── Test 2: Faculty B context is different from A ───────────────────────
  test("2. Faculty B context is isolated from Faculty A", () => {
    const ctxA = ContextBuilder.build(makeReq({ userId: "faculty-a", instituteName: "UVPCE" }));
    const ctxB = ContextBuilder.build(makeReq({ userId: "faculty-b", instituteName: "MIT" }));

    expect(ctxA.user.id).not.toBe(ctxB.user.id);
    expect(ctxA.user.instituteId).not.toBe(ctxB.user.instituteId);
    expect(ctxA.requestId).not.toBe(ctxB.requestId);
  });

  // ── Test 3: Different institute users have different instituteId ─────────
  test("3. Institute isolation: different institute users have different instituteId", () => {
    const uvpce = ContextBuilder.build(makeReq({ instituteName: "UVPCE" }));
    const mit   = ContextBuilder.build(makeReq({ instituteName: "MIT" }));

    expect(uvpce.user.instituteId).toBe("UVPCE");
    expect(mit.user.instituteId).toBe("MIT");
    expect(uvpce.user.instituteId).not.toBe(mit.user.instituteId);
  });

  // ── Test 4: Different roles have different capabilities ─────────────────
  test("4. Role-based capabilities differ: admin can write, faculty cannot", () => {
    const faculty = ContextBuilder.build(makeReq({ role: "faculty" }));
    const admin   = ContextBuilder.build(makeReq({ role: "admin" }));

    expect(faculty.capabilities.canReadData).toBe(true);
    expect(faculty.capabilities.canWriteData).toBe(false);
    expect(faculty.capabilities.canManageUsers).toBe(false);

    expect(admin.capabilities.canReadData).toBe(true);
    expect(admin.capabilities.canWriteData).toBe(true);
    expect(admin.capabilities.canManageUsers).toBe(true);
  });

  // ── Test 5: Missing module → UNKNOWN, not invented ──────────────────────
  test("5. Missing module_id → contextStatus.moduleId = UNKNOWN, not invented", () => {
    const ctx = ContextBuilder.build(makeReq({ body: { message: "test" } }));

    expect(ctx.location.moduleId).toBeNull();
    expect(ctx.contextStatus.moduleId).toBe(CONTEXT_STATUS.UNKNOWN);
  });

  // ── Test 6: Selected module is KNOWN ────────────────────────────────────
  test("6. Provided module_id → contextStatus.moduleId = KNOWN", () => {
    const ctx = ContextBuilder.build(makeReq({
      body: { message: "test", locationContext: { moduleId: "research-001" } }
    }));

    expect(ctx.location.moduleId).toBe("research-001");
    expect(ctx.contextStatus.moduleId).toBe(CONTEXT_STATUS.KNOWN);
  });

  // ── Test 7: Form ID propagated correctly ────────────────────────────────
  test("7. form_id propagates from locationContext", () => {
    const ctx = ContextBuilder.build(makeReq({
      body: { message: "test", locationContext: { moduleId: "m-01", formId: "form-42" } }
    }));

    expect(ctx.location.formId).toBe("form-42");
    expect(ctx.contextStatus.formId).toBe(CONTEXT_STATUS.KNOWN);
  });

  // ── Test 8: Academic year from frontend is KNOWN ─────────────────────────
  test("8. Academic year from locationContext → KNOWN", () => {
    const ctx = ContextBuilder.build(makeReq({
      body: { message: "test", locationContext: { academicYear: "2026-27" } }
    }));

    expect(ctx.location.academicYear).toBe("2026-27");
    expect(ctx.contextStatus.academicYear).toBe(CONTEXT_STATUS.KNOWN);
    expect(ctx.contextSources.academicYear).toBe(CONTEXT_SOURCE.FRONTEND);
  });

  // ── Test 9: Absent academic year → null, UNKNOWN ────────────────────────
  test("9. Absent academic year → null, contextStatus = UNKNOWN, not invented", () => {
    const ctx = ContextBuilder.build(makeReq({ body: { message: "test" } }));

    expect(ctx.location.academicYear).toBeNull();
    expect(ctx.contextStatus.academicYear).toBe(CONTEXT_STATUS.UNKNOWN);
  });

  // ── Test 10: Route change reflected in new context ───────────────────────
  test("10. New request with different route gives updated page context", () => {
    const ctxDashboard = ContextBuilder.build(makeReq({
      body: { message: "test", locationContext: { route: "adminDashboard", page: "Dashboard" } }
    }));
    const ctxDataMgr = ContextBuilder.build(makeReq({
      body: { message: "test", locationContext: { route: "excelManager" } }
    }));

    expect(ctxDashboard.location.page).toBe("Dashboard");
    // excelManager resolves to "Data Manager" via VIEW_TITLE_MAP
    expect(ctxDataMgr.location.page).toBe("Data Manager");
  });

  // ── Test 11: Conversation isolation — different users get different requestIds ──
  test("11. Each request gets a unique requestId (conversation isolation)", () => {
    const ctx1 = ContextBuilder.build(makeReq({ userId: "user-1" }));
    const ctx2 = ContextBuilder.build(makeReq({ userId: "user-2" }));
    const ctx3 = ContextBuilder.build(makeReq({ userId: "user-1" })); // same user, new request

    expect(ctx1.requestId).not.toBe(ctx2.requestId);
    expect(ctx1.requestId).not.toBe(ctx3.requestId); // same user still gets unique requestId
  });

  // ── Test 12: Permission isolation — permissions come from JWT ────────────
  test("12. Permissions from JWT, not from body", () => {
    const req = makeReq({
      role: "faculty",
      permissions: ["data.read"],
      body: { message: "test" },
    });
    const ctx = ContextBuilder.build(req);

    expect(ctx.user.permissions).toEqual(["data.read"]);
    expect(ctx.capabilities.canReadData).toBe(true);
    expect(ctx.capabilities.canWriteData).toBe(false); // not granted in JWT
  });

  // ── Test 13: Malformed locationContext — graceful default ────────────────
  test("13. Malformed locationContext (array/null) → defaults, no crash", () => {
    const reqArr  = makeReq({ body: { message: "test", locationContext: [1, 2, 3] } });
    const reqNull = makeReq({ body: { message: "test", locationContext: null } });

    expect(() => ContextBuilder.build(reqArr)).not.toThrow();
    expect(() => ContextBuilder.build(reqNull)).not.toThrow();

    const ctxArr = ContextBuilder.build(reqArr);
    expect(ctxArr.location.moduleId).toBeNull();
  });

  // ── Test 14: Spoofed role in frontend body → JWT role used ───────────────
  test("14. SECURITY: Frontend-spoofed role in body is SILENTLY IGNORED", () => {
    const req = makeReq({ role: "faculty" });
    // Simulate a malicious frontend sending role: "super_admin" in body
    req.body.role = "super_admin";
    req.body.user = { role: "super_admin", permissions: ["*"] };

    const ctx = ContextBuilder.build(req);

    // Must use JWT role, NOT body role
    expect(ctx.user.role).toBe("faculty");
    expect(ctx.capabilities.canManageUsers).toBe(false);
    expect(ctx.capabilities.canManageInstitute).toBe(false);
  });

  // ── Test 15: Spoofed permissions in frontend body → JWT permissions used ──
  test("15. SECURITY: Frontend-spoofed permissions in body are SILENTLY IGNORED", () => {
    const req = makeReq({ role: "student", permissions: [] });
    // Malicious body injection
    req.body.permissions = ["data.write", "user.write", "database.write"];
    req.body.locationContext = { permissions: ["admin", "write"] };

    const ctx = ContextBuilder.build(req);

    // Must use empty permissions from JWT, NOT body
    expect(ctx.user.permissions).toEqual([]);
    expect(ctx.capabilities.canWriteData).toBe(false);
    expect(ctx.capabilities.canManageUsers).toBe(false);
  });

});

// ─────────────────────────────────────────────────────────────────────────────
describe("ContextConflictDetector — Contextual Conflict Tests", () => {

  test("No module selected + fill action → MODULE_UNKNOWN conflict", () => {
    const ctx = {
      location: { moduleId: null, formId: null, page: "Data Manager" },
      contextStatus: { moduleId: "UNKNOWN", formId: "UNKNOWN" },
    };
    const conflict = ContextConflictDetector.check(ctx, "fill this form");
    expect(conflict.hasConflict).toBe(true);
    expect(conflict.conflictType).toBe(CONFLICT_TYPES.MODULE_UNKNOWN);
  });

  test("Module selected + fill action → no MODULE_UNKNOWN conflict", () => {
    const ctx = {
      location: { moduleId: "research-001", formId: null, page: "Data Manager" },
      contextStatus: { moduleId: "KNOWN", formId: "UNKNOWN" },
    };
    // MODULE_UNKNOWN won't fire because moduleId is KNOWN
    const conflict = ContextConflictDetector.check(ctx, "fill this form");
    // May be FORM_UNKNOWN (medium) or no conflict — not MODULE_UNKNOWN
    expect(conflict.conflictType).not.toBe(CONFLICT_TYPES.MODULE_UNKNOWN);
  });

  test("Year mismatch in message → YEAR_CONFLICT detected", () => {
    const ctx = {
      location: { moduleId: null, formId: null, academicYear: "2026-27" },
      contextStatus: { moduleId: "UNKNOWN", formId: "UNKNOWN", academicYear: "KNOWN" },
    };
    const conflict = ContextConflictDetector.check(ctx, "show data for 2024-25");
    expect(conflict.hasConflict).toBe(true);
    expect(conflict.conflictType).toBe(CONFLICT_TYPES.YEAR_CONFLICT);
  });

  test("No conflict for normal message", () => {
    const ctx = {
      location: { moduleId: "m1", formId: "f1", academicYear: "2026-27" },
      contextStatus: { moduleId: "KNOWN", formId: "KNOWN", academicYear: "KNOWN" },
    };
    const conflict = ContextConflictDetector.check(ctx, "how are you?");
    expect(conflict.hasConflict).toBe(false);
    expect(conflict.conflictType).toBe(CONFLICT_TYPES.NONE);
  });

});

// ─────────────────────────────────────────────────────────────────────────────
describe("SystemPromptBuilder — Context-Aware Prompts", () => {

  test("Prompt includes role, institute, page when available", () => {
    const ctx = {
      user: { role: "faculty", name: "Dr. Smith", instituteId: "UVPCE", departmentId: "CS", displayName: "Dr. Smith" },
      location: { page: "Data Manager", moduleId: "research-001", formId: null, academicYear: "2026-27" },
      capabilities: { canReadData: true, canWriteData: false, canGenerateFiles: true, canViewAnalytics: false, canManageModules: false, canManageUsers: false },
      conversation: { summary: null },
      contextStatus: { moduleId: "KNOWN", formId: "UNKNOWN", academicYear: "KNOWN" },
    };

    const prompt = SystemPromptBuilder.build(ctx);

    expect(prompt).toContain("Faculty Member");
    expect(prompt).toContain("UVPCE");
    expect(prompt).toContain("Data Manager");
    expect(prompt).toContain("research-001");
    expect(prompt).toContain("2026-27");
    // Must not contain blank sections
    expect(prompt).not.toContain("undefined");
    expect(prompt).not.toContain("null");
  });

  test("Summary line reflects context correctly", () => {
    const ctx = {
      user: { role: "faculty", instituteId: "UVPCE" },
      location: { page: "Data Manager", moduleId: "r-001", academicYear: "2026-27" },
    };
    const line = SystemPromptBuilder.buildSummaryLine(ctx);
    expect(line).toContain("faculty");
    expect(line).toContain("UVPCE");
    expect(line).toContain("Data Manager");
    expect(line).toContain("r-001");
  });

});
