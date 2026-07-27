/**
 * tests/unit/middleware/auth.test.js
 *
 * Tests authenticateToken, authorizeRoles, generateAccessToken,
 * generateRefreshToken, revokeToken, isRevoked.
 */

const jwt = require("jsonwebtoken");
const {
  authenticateToken,
  authorizeRoles,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  revokeToken,
  isRevoked,
} = require("../../../middleware/auth");

const SECRET  = "test_jwt_secret_for_unit_tests_32chars!!";
const REFRESH = "test_refresh_secret_for_unit_tests_32chars!";

const testPayload = {
  userId:        "user-123",
  _id:           "mongo-id-abc",
  role:          "faculty",
  instituteName: "UVPCE",
  username:      "faculty_test",
  department:    "CE",
  permissions:   [],
  sessionId:     "session-xyz",
};

function mockReqWithToken(token) {
  return {
    headers: { authorization: `Bearer ${token}` },
    ip:      "127.0.0.1",
    traceId: "trace-abc",
    user:    null,
  };
}

function mockRes() {
  const res = { _status: 200, _body: null };
  res.status = (s) => { res._status = s; return res; };
  res.json   = (b) => { res._body = b; return res; };
  return res;
}

// ─── Token Generation ────────────────────────────────────────────────────────
describe("generateAccessToken / generateRefreshToken", () => {
  test("generates a valid access token with correct payload", () => {
    const token   = generateAccessToken(testPayload);
    const decoded = jwt.verify(token, SECRET);
    expect(decoded.userId).toBe("user-123");
    expect(decoded.role).toBe("faculty");
    expect(decoded.jti).toBeDefined();
  });

  test("access token expires in 15m (exp close to iat + 900)", () => {
    const token   = generateAccessToken(testPayload);
    const decoded = jwt.decode(token);
    const delta   = decoded.exp - decoded.iat;
    expect(delta).toBe(900); // 15 min
  });

  test("generates a valid refresh token", () => {
    const token   = generateRefreshToken({ userId: "user-123", sessionId: "sess-abc" });
    const decoded = verifyRefreshToken(token);
    expect(decoded.userId).toBe("user-123");
    expect(decoded.sessionId).toBe("sess-abc");
  });

  test("access and refresh tokens are signed with different secrets", () => {
    const access  = generateAccessToken(testPayload);
    const refresh = generateRefreshToken({ userId: "user-123", sessionId: "s" });
    // Cross-verify should fail
    expect(() => jwt.verify(access, REFRESH)).toThrow();
    expect(() => jwt.verify(refresh, SECRET)).toThrow();
  });
});

// ─── Token Revocation ────────────────────────────────────────────────────────
describe("revokeToken / isRevoked", () => {
  test("isRevoked returns false for unknown token", () => {
    expect(isRevoked("unknown-jti")).toBe(false);
  });

  test("revokeToken causes isRevoked to return true", () => {
    const jti = "jti-to-revoke-" + Date.now();
    revokeToken(jti, 60);
    expect(isRevoked(jti)).toBe(true);
  });

  test("different JTIs are independent", () => {
    revokeToken("jti-aaa", 60);
    expect(isRevoked("jti-bbb")).toBe(false);
  });
});

// ─── authenticateToken ────────────────────────────────────────────────────────
describe("authenticateToken middleware", () => {
  test("rejects request with no Authorization header → 401", () => {
    const req  = { headers: {}, ip: "127.0.0.1", traceId: "t1" };
    const res  = mockRes();
    const next = jest.fn();
    authenticateToken(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });

  test("rejects malformed token → 401", async () => {
    const req  = mockReqWithToken("not.a.valid.jwt");
    const res  = mockRes();
    const next = jest.fn();
    authenticateToken(req, res, next);
    await new Promise(r => setTimeout(r, 50));
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });

  test("accepts valid token and populates req.user", async () => {
    const token = generateAccessToken(testPayload);
    const req   = mockReqWithToken(token);
    const res   = mockRes();
    const next  = jest.fn();
    authenticateToken(req, res, next);
    await new Promise(r => setTimeout(r, 50));
    expect(next).toHaveBeenCalled();
    expect(req.user.userId).toBe("user-123");
    expect(req.user.role).toBe("faculty");
  });

  test("rejects revoked token → 401", async () => {
    const token   = generateAccessToken(testPayload);
    const decoded = jwt.decode(token);
    revokeToken(decoded.jti, 60);

    const req  = mockReqWithToken(token);
    const res  = mockRes();
    const next = jest.fn();
    authenticateToken(req, res, next);
    await new Promise(r => setTimeout(r, 50));
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });
});

// ─── authorizeRoles ──────────────────────────────────────────────────────────
describe("authorizeRoles middleware", () => {
  function makeAuthedReq(role) {
    return { user: { userId: "u1", role }, traceId: "t1", originalUrl: "/test" };
  }

  test("allows request when role matches", () => {
    const req  = makeAuthedReq("admin");
    const res  = mockRes();
    const next = jest.fn();
    authorizeRoles("admin", "super_admin")(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("blocks request when role does not match → 403", () => {
    const req  = makeAuthedReq("student");
    const res  = mockRes();
    const next = jest.fn();
    authorizeRoles("admin", "super_admin")(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(403);
  });

  test("blocks request with no user context → 403", () => {
    const req  = { user: null, traceId: "t", originalUrl: "/" };
    const res  = mockRes();
    const next = jest.fn();
    authorizeRoles("admin")(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(403);
  });
});
