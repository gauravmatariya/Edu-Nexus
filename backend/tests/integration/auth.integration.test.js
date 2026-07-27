/**
 * tests/integration/auth.integration.test.js
 *
 * End-to-end authentication flow tests using MongoDB Memory Server
 * and the real Express app (no mocked routes).
 */

const supertest = require("supertest");
const mongoose  = require("mongoose");
const bcrypt    = require("bcryptjs");
const { User }  = require("../../models/User");
const { connectDB, cleanupDB, clearCollections } = require("./setup");

// Lazy-load the app AFTER globalSetup has set env vars
let app;
beforeAll(async () => {
  await connectDB();
  // Import app without starting the server
  app = require("../../server");
});

afterAll(async () => {
  await cleanupDB();
});

afterEach(async () => {
  await clearCollections(User);
});

const BASE_URL = "";

async function seedUser(overrides = {}) {
  const pw = await bcrypt.hash("ValidPass@123", 10);
  return User.create({
    userId:        require("crypto").randomUUID(),
    username:      "testuser_" + Math.random().toString(36).slice(2),
    password:      pw,
    role:          "faculty",
    instituteName: "UVPCE",
    department:    "CE",
    ...overrides,
  });
}

// ─── POST /signup ─────────────────────────────────────────────────────────────
describe("POST /signup", () => {
  const validBody = () => ({
    name:          "Test Faculty",
    username:      "faculty_" + Math.random().toString(36).slice(2),
    email:         `test_${Date.now()}@uvpce.test`,
    password:      "ValidPass@123",
    role:          "faculty",
    instituteName: "UVPCE",
    department:    "CE",
  });

  test("creates a new faculty account → 201", async () => {
    const res = await supertest(app).post("/signup").send(validBody());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.userId).toBeDefined();
  });

  test("rejects duplicate username → 409", async () => {
    const body = validBody();
    await supertest(app).post("/signup").send(body);
    body.email = `other_${Date.now()}@uvpce.test`;
    const res = await supertest(app).post("/signup").send(body);
    expect(res.status).toBe(409);
  });

  test("rejects admin role registration → 403", async () => {
    const res = await supertest(app).post("/signup").send({
      ...validBody(),
      role: "admin",
    });
    expect(res.status).toBe(403);
  });

  test("rejects invalid institute → 400", async () => {
    const res = await supertest(app).post("/signup").send({
      ...validBody(),
      instituteName: "INVALID_INST",
    });
    expect(res.status).toBe(400);
  });

  test("requires department for faculty → 400", async () => {
    const body = validBody();
    delete body.department;
    const res = await supertest(app).post("/signup").send(body);
    expect(res.status).toBe(400);
  });
});

// ─── POST /login ──────────────────────────────────────────────────────────────
describe("POST /login", () => {
  test("returns accessToken and refreshToken on valid login → 200", async () => {
    const user = await seedUser({ username: "login_test_user" });
    const res  = await supertest(app).post("/login").send({
      username: "login_test_user",
      password: "ValidPass@123",
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.token).toBeDefined(); // backward compat
    expect(res.body.user.role).toBe("faculty");
  });

  test("rejects wrong password → 401", async () => {
    await seedUser({ username: "login_wrong_pw" });
    const res = await supertest(app).post("/login").send({
      username: "login_wrong_pw",
      password: "WrongPassword",
    });
    expect(res.status).toBe(401);
  });

  test("rejects unknown username → 401", async () => {
    const res = await supertest(app).post("/login").send({
      username: "nobody_xyz",
      password: "pass",
    });
    expect(res.status).toBe(401);
  });

  test("increments failedLoginAttempts on bad password", async () => {
    await seedUser({ username: "lockout_test" });
    await supertest(app).post("/login").send({ username: "lockout_test", password: "wrong" });
    const updated = await User.findOne({ username: "lockout_test" });
    expect(updated.failedLoginAttempts).toBe(1);
  });

  test("locks account after 5 failed attempts → 423", async () => {
    await seedUser({ username: "lockout_account_test" });
    for (let i = 0; i < 5; i++) {
      await supertest(app).post("/login").send({ username: "lockout_account_test", password: "wrong" });
    }
    const res = await supertest(app).post("/login").send({
      username: "lockout_account_test",
      password: "wrong",
    });
    expect(res.status).toBe(423);
    expect(res.body.message).toMatch(/locked/i);
    expect(res.body.lockedUntil).toBeDefined();
  });

  test("requires username and password → 400", async () => {
    const res = await supertest(app).post("/login").send({ username: "only" });
    expect(res.status).toBe(400);
  });
});

// ─── POST /api/auth/refresh ────────────────────────────────────────────────────
describe("POST /api/auth/refresh", () => {
  test("returns new accessToken with valid refreshToken → 200", async () => {
    const user    = await seedUser({ username: "refresh_test_user" });
    const login   = await supertest(app).post("/login").send({
      username: "refresh_test_user",
      password: "ValidPass@123",
    });
    const { refreshToken } = login.body;

    const res = await supertest(app)
      .post("/api/auth/refresh")
      .send({ refreshToken });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
  });

  test("rejects invalid refresh token → 401", async () => {
    const res = await supertest(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: "not.a.valid.token" });
    expect(res.status).toBe(401);
  });

  test("requires refreshToken in body → 400", async () => {
    const res = await supertest(app).post("/api/auth/refresh").send({});
    expect(res.status).toBe(400);
  });
});

// ─── POST /api/auth/logout ─────────────────────────────────────────────────────
describe("POST /api/auth/logout", () => {
  test("logs out successfully → 200", async () => {
    const user  = await seedUser({ username: "logout_user" });
    const login = await supertest(app).post("/login").send({
      username: "logout_user",
      password: "ValidPass@123",
    });
    const { token } = login.body;

    const res = await supertest(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`)
      .send();

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test("logout without token → 401", async () => {
    const res = await supertest(app).post("/api/auth/logout").send();
    expect(res.status).toBe(401);
  });
});
