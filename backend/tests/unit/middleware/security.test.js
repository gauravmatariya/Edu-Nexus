/**
 * tests/unit/middleware/security.test.js
 *
 * Tests for validateContentType, sanitizeOutput, strictRateLimiter (via mock).
 */

const { validateContentType, sanitizeOutput } = require("../../../middleware/security");

// Helper to create minimal mock req/res/next
function mockHttp({ method = "POST", contentType = "application/json", body = {}, headers = {} } = {}) {
  const req = {
    method,
    headers: { "content-type": contentType, "content-length": "10", ...headers },
    body,
    ip: "127.0.0.1",
    traceId: "test-trace-123",
    originalUrl: "/test",
  };
  const res = {
    _status: 200,
    _body: null,
    status(s) { this._status = s; return this; },
    json(b) { this._body = b; return this; },
  };
  const next = jest.fn();
  return { req, res, next };
}

// ─── validateContentType ────────────────────────────────────────────────────
describe("validateContentType middleware", () => {
  test("allows GET requests without content-type check", () => {
    const { req, res, next } = mockHttp({ method: "GET", contentType: "text/html" });
    validateContentType(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("allows POST with application/json", () => {
    const { req, res, next } = mockHttp({ method: "POST", contentType: "application/json" });
    validateContentType(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("allows POST with multipart/form-data (file upload)", () => {
    const { req, res, next } = mockHttp({ method: "POST", contentType: "multipart/form-data; boundary=abc" });
    validateContentType(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test("rejects POST with text/plain when body present", () => {
    const { req, res, next } = mockHttp({ method: "POST", contentType: "text/plain" });
    validateContentType(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(415);
    expect(res._body).toHaveProperty("error");
  });

  test("rejects PUT with wrong content-type", () => {
    const { req, res, next } = mockHttp({ method: "PUT", contentType: "application/xml" });
    validateContentType(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(415);
  });

  test("allows DELETE without body (no content-type required)", () => {
    const { req, res, next } = mockHttp({ method: "DELETE", contentType: "" });
    req.headers["content-length"] = "0";
    validateContentType(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});

// ─── sanitizeOutput ─────────────────────────────────────────────────────────
describe("sanitizeOutput middleware", () => {
  function runSanitize(body) {
    const req = {};
    let captured = null;
    const res = {
      json: jest.fn((b) => { captured = b; }),
    };
    const next = jest.fn();
    sanitizeOutput(req, res, next);
    expect(next).toHaveBeenCalled();
    res.json(body);
    return captured;
  }

  test("passes through normal response without modification", () => {
    const body = { success: true, name: "Alice" };
    expect(runSanitize(body)).toEqual({ success: true, name: "Alice" });
  });

  test("strips password field from user object", () => {
    const body = { _id: "123", username: "alice", password: "secret123" };
    const result = runSanitize(body);
    expect(result).not.toHaveProperty("password");
    expect(result).toHaveProperty("username", "alice");
  });

  test("strips __v from mongoose documents", () => {
    const body = { _id: "123", name: "Alice", __v: 0 };
    const result = runSanitize(body);
    expect(result).not.toHaveProperty("__v");
  });

  test("strips passwordHistory array", () => {
    const body = { userId: "abc", passwordHistory: ["hash1", "hash2"] };
    const result = runSanitize(body);
    expect(result).not.toHaveProperty("passwordHistory");
  });

  test("strips google OAuth tokens but keeps email", () => {
    const body = {
      userId: "abc",
      google: { access_token: "TOKEN", refresh_token: "REFRESH", email: "alice@test.com" },
    };
    const result = runSanitize(body);
    expect(result.google).not.toHaveProperty("access_token");
    expect(result.google).not.toHaveProperty("refresh_token");
    expect(result.google).toHaveProperty("email", "alice@test.com");
    expect(result.google).toHaveProperty("connected", true);
  });

  test("handles nested user in array (e.g. user list)", () => {
    const body = {
      users: [
        { name: "A", password: "pw1", __v: 0 },
        { name: "B", password: "pw2", __v: 0 },
      ],
    };
    const result = runSanitize(body);
    result.users.forEach((u) => {
      expect(u).not.toHaveProperty("password");
      expect(u).not.toHaveProperty("__v");
    });
  });
});
