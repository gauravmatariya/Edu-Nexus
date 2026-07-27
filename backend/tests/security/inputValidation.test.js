/**
 * tests/security/inputValidation.test.js
 *
 * Validates injection prevention, oversized payloads, and malformed input handling.
 */

const supertest = require("supertest");
const mongoose  = require("mongoose");
const { User }  = require("../../models/User");
const bcrypt    = require("bcryptjs");
const { connectDB, cleanupDB, authAgent } = require("../integration/setup");

let app;
let token;

beforeAll(async () => {
  await connectDB();
  app = require("../../server");

  const pw = await bcrypt.hash("ValidPass@123", 10);
  const facultyUser = await User.create({
    userId:        require("crypto").randomUUID(),
    username:      "security_input_test",
    password:      pw,
    role:          "faculty",
    instituteName: "UVPCE",
    department:    "CE",
  });
  const agent = authAgent(app, facultyUser);
  token = agent.token;
});

afterAll(async () => {
  await cleanupDB();
});

// ─── MongoDB Injection ────────────────────────────────────────────────────────
describe("MongoDB Injection Prevention", () => {
  test("$where in query param is sanitized — no crash", async () => {
    const res = await supertest(app)
      .get("/api/records?moduleName[$where]=function(){return true}")
      .set("Authorization", `Bearer ${token}`);
    // Should not crash with 500 — any other status is acceptable
    expect(res.status).not.toBe(500);
  });

  test("$gt operator in JSON body is sanitized", async () => {
    const res = await supertest(app)
      .post("/login")
      .send({ username: { "$gt": "" }, password: "anything" });
    // Should not succeed in finding a user
    expect([400, 401, 422]).toContain(res.status);
    expect(res.body.success).not.toBe(true);
  });

  test("$ne operator in password field is blocked", async () => {
    const res = await supertest(app)
      .post("/login")
      .send({ username: "security_input_test", password: { "$ne": null } });
    expect([400, 401, 422]).toContain(res.status);
  });
});

// ─── Content Type Validation ──────────────────────────────────────────────────
describe("Content-Type Validation", () => {
  test("POST with text/plain → 415", async () => {
    const res = await supertest(app)
      .post("/save-data")
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "text/plain")
      .send("not json");
    expect(res.status).toBe(415);
  });

  test("POST with application/xml → 415", async () => {
    const res = await supertest(app)
      .post("/save-data")
      .set("Authorization", `Bearer ${token}`)
      .set("Content-Type", "application/xml")
      .send("<data>test</data>");
    expect(res.status).toBe(415);
  });
});

// ─── Malformed JSON ───────────────────────────────────────────────────────────
describe("Malformed Request Handling", () => {
  test("malformed JSON body → 400/4xx", async () => {
    const res = await supertest(app)
      .post("/login")
      .set("Content-Type", "application/json")
      .send("{invalid json{");
    expect([400, 422]).toContain(res.status);
  });

  test("empty body on POST that requires fields → 400/422", async () => {
    const res = await supertest(app)
      .post("/login")
      .set("Content-Type", "application/json")
      .send("{}");
    expect([400, 422]).toContain(res.status);
  });
});

// ─── XSS Payload ─────────────────────────────────────────────────────────────
describe("XSS Payload Storage Safety", () => {
  test("XSS payload in save-data is stored as literal string (not executed)", async () => {
    const xssPayload = '<script>alert("xss")</script>';
    const res = await supertest(app)
      .post("/save-data")
      .set("Authorization", `Bearer ${token}`)
      .send({
        userId:   "security_input_test",
        moduleId: "faculty_profile",
        data:     { full_name: xssPayload },
        recordId: null,
      });
    // Should not return a 500 (crash) — storing literally is fine
    expect(res.status).not.toBe(500);
  });
});

// ─── Path Traversal ───────────────────────────────────────────────────────────
describe("Path Traversal Prevention", () => {
  test("path traversal in route param → 400/404, not file disclosure", async () => {
    const res = await supertest(app)
      .get("/api/modules/../../etc/passwd")
      .set("Authorization", `Bearer ${token}`);
    expect([400, 404]).toContain(res.status);
    expect(res.text || "").not.toMatch(/root:x:0:0|root:\*:/);
  });
});
