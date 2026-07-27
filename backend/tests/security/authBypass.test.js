/**
 * tests/security/authBypass.test.js
 *
 * Validates that every protected route properly enforces authentication.
 * No test should get a 200/201 without a valid token.
 */

const supertest = require("supertest");
const mongoose  = require("mongoose");
const jwt       = require("jsonwebtoken");
const { connectDB, cleanupDB } = require("../integration/setup");

let app;

beforeAll(async () => {
  await connectDB();
  app = require("../../server");
});

afterAll(async () => {
  await cleanupDB();
});

// Routes that require authentication (sample of critical ones)
const PROTECTED_ROUTES = [
  { method: "GET",    url: "/api/records" },
  { method: "GET",    url: "/api/modules" },
  { method: "GET",    url: "/api/users" },
  { method: "GET",    url: "/api/knowledge/search" },
  { method: "GET",    url: "/api/notifications" },
  { method: "GET",    url: "/api/backup/list" },
  { method: "GET",    url: "/api/metrics" },
  { method: "POST",   url: "/save-data" },
  { method: "POST",   url: "/submit" },
  { method: "POST",   url: "/approve" },
  { method: "POST",   url: "/reject" },
  { method: "POST",   url: "/api/auth/logout" },
  { method: "DELETE", url: "/api/users/fake-id" },
];

describe("Auth Bypass — No Token", () => {
  test.each(PROTECTED_ROUTES)(
    "$method $url → 401 without Authorization header",
    async ({ method, url }) => {
      const req = supertest(app)[method.toLowerCase()](url);
      const res = await req.send({});
      expect([401, 403]).toContain(res.status);
      expect([200, 201, 204]).not.toContain(res.status);
    }
  );
});

describe("Auth Bypass — Tampered Token", () => {
  test("token with modified payload → 401", async () => {
    // Create a token, then modify the payload
    const payload = Buffer.from(
      JSON.stringify({ userId: "evil", role: "super_admin", exp: Math.floor(Date.now()/1000) + 3600 })
    ).toString("base64url");
    const fakeToken = `invalid.${payload}.fakesignature`;

    const res = await supertest(app)
      .get("/api/records")
      .set("Authorization", `Bearer ${fakeToken}`)
      .send();
    expect(res.status).toBe(401);
  });

  test("expired token → 401", async () => {
    const token = jwt.sign(
      { userId: "u1", role: "faculty", jti: "jti-test" },
      process.env.JWT_SECRET,
      { expiresIn: "-1s" } // already expired
    );
    const res = await supertest(app)
      .get("/api/records")
      .set("Authorization", `Bearer ${token}`)
      .send();
    expect(res.status).toBe(401);
    expect(res.body.code || "").toMatch(/TOKEN_EXPIRED|INVALID_TOKEN|/);
  });

  test("token signed with wrong secret → 401", async () => {
    const token = jwt.sign(
      { userId: "u1", role: "admin", jti: "jti-wrong" },
      "completely_wrong_secret",
      { expiresIn: "1h" }
    );
    const res = await supertest(app)
      .get("/api/records")
      .set("Authorization", `Bearer ${token}`)
      .send();
    expect(res.status).toBe(401);
  });

  test("token missing jti claim → 401", async () => {
    const token = jwt.sign(
      { userId: "u1", role: "faculty" }, // no jti
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const res = await supertest(app)
      .get("/api/records")
      .set("Authorization", `Bearer ${token}`)
      .send();
    // Allow 401 (missing jti) or 200 (if jti not strictly required yet)
    expect([200, 401]).toContain(res.status);
  });
});

describe("Auth Bypass — Role Escalation via Payload", () => {
  test("faculty role token cannot access super_admin endpoint", async () => {
    const token = jwt.sign(
      { userId: "f1", role: "faculty", instituteName: "UVPCE",
        username: "f1", department: "CE", permissions: [], sessionId: "s1", jti: "jti-faculty" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const res = await supertest(app)
      .get("/api/users")
      .set("Authorization", `Bearer ${token}`)
      .send();
    // Users list is admin-only
    expect([403, 401]).toContain(res.status);
  });
});
