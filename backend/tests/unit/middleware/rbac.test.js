/**
 * tests/unit/middleware/rbac.test.js
 *
 * Tests requirePermission, requireOwnership, requireInstituteScope.
 */

const {
  requirePermission,
  requireOwnership,
  requireInstituteScope,
  requireApprovalAuthority,
  hasPermission,
  ROLE_PERMISSIONS,
} = require("../../../middleware/rbac");

function mockRes() {
  const res = { _status: 200, _body: null };
  res.status = (s) => { res._status = s; return res; };
  res.json   = (b) => { res._body = b; return res; };
  return res;
}

function makeUser(role, overrides = {}) {
  return {
    userId: "user-abc",
    role,
    instituteName: "UVPCE",
    department:    "CE",
    permissions:   [],
    ...overrides,
  };
}

// ─── hasPermission ────────────────────────────────────────────────────────────
describe("hasPermission", () => {
  test("super_admin wildcard grants all permissions", () => {
    const user = makeUser("super_admin");
    expect(hasPermission(user, "delete", "user")).toBe(true);
    expect(hasPermission(user, "approve", "record")).toBe(true);
  });

  test("faculty can read:module and write:record", () => {
    const user = makeUser("faculty");
    expect(hasPermission(user, "read",  "module")).toBe(true);
    expect(hasPermission(user, "write", "record")).toBe(true);
  });

  test("faculty cannot delete:module", () => {
    const user = makeUser("faculty");
    expect(hasPermission(user, "delete", "module")).toBe(false);
  });

  test("student cannot approve:record", () => {
    const user = makeUser("student");
    expect(hasPermission(user, "approve", "record")).toBe(false);
  });

  test("per-user permission override grants extra access", () => {
    const user = makeUser("faculty", { permissions: ["approve:record"] });
    expect(hasPermission(user, "approve", "record")).toBe(true);
  });

  test("per-user deny override (! prefix) blocks role-granted access", () => {
    const user = makeUser("admin", { permissions: ["!read:module"] });
    expect(hasPermission(user, "read", "module")).toBe(false);
  });
});

// ─── requirePermission ────────────────────────────────────────────────────────
describe("requirePermission middleware", () => {
  test("allows super_admin any permission", () => {
    const req  = { user: makeUser("super_admin"), traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    requirePermission("delete", "user")(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("blocks student from approve:record → 403", () => {
    const req  = { user: makeUser("student"), traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    requirePermission("approve", "record")(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(403);
  });

  test("returns 401 when req.user is missing", () => {
    const req  = { user: null, traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    requirePermission("read", "module")(req, res, next);
    expect(res._status).toBe(401);
  });
});

// ─── requireInstituteScope ────────────────────────────────────────────────────
describe("requireInstituteScope middleware", () => {
  test("super_admin bypasses institute scope check", () => {
    const req  = {
      user: makeUser("super_admin"),
      params: { instituteName: "BSPP" },
      query:  {},
      body:   {},
    };
    const res  = mockRes();
    const next = jest.fn();
    requireInstituteScope("instituteName")(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("institute_admin accessing own institute passes", () => {
    const req = {
      user: makeUser("institute_admin", { instituteName: "UVPCE" }),
      params: { instituteName: "UVPCE" },
      query: {},
      body:  {},
    };
    const res  = mockRes();
    const next = jest.fn();
    requireInstituteScope("instituteName")(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("institute_admin accessing different institute → 403", () => {
    const req = {
      user: makeUser("institute_admin", { instituteName: "UVPCE" }),
      params: { instituteName: "BSPP" },
      query: {},
      body:  {},
    };
    const res  = mockRes();
    const next = jest.fn();
    requireInstituteScope("instituteName")(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(403);
  });
});

// ─── requireApprovalAuthority ─────────────────────────────────────────────────
describe("requireApprovalAuthority middleware", () => {
  test("admin can approve", () => {
    const req  = { user: makeUser("admin"), traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    requireApprovalAuthority(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("faculty cannot approve → 403", () => {
    const req  = { user: makeUser("faculty"), traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    requireApprovalAuthority(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(403);
  });
});
