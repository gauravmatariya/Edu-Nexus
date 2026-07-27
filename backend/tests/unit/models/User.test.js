/**
 * tests/unit/models/User.test.js
 *
 * Tests User model instance methods against MongoDB Memory Server.
 */

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const { User } = require("../../../models/User");

beforeAll(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

afterEach(async () => {
  await User.deleteMany({});
});

async function createUser(overrides = {}) {
  const password = await bcrypt.hash("password123", 10);
  return User.create({
    userId:   "u-" + Math.random().toString(36).slice(2),
    username: "user_" + Math.random().toString(36).slice(2),
    password,
    role:     "faculty",
    instituteName: "UVPCE",
    ...overrides,
  });
}

describe("User.isLocked()", () => {
  test("returns falsy when lockedUntil is null", async () => {
    const user = await createUser({ lockedUntil: null });
    expect(user.isLocked()).toBeFalsy();
  });

  test("returns falsy when lockedUntil is in the past", async () => {
    const past = new Date(Date.now() - 60000);
    const user = await createUser({ lockedUntil: past });
    expect(user.isLocked()).toBeFalsy();
  });

  test("returns truthy when lockedUntil is in the future", async () => {
    const future = new Date(Date.now() + 60000);
    const user = await createUser({ lockedUntil: future });
    expect(user.isLocked()).toBeTruthy();
  });
});

describe("User.recordFailedLogin()", () => {
  test("increments failedLoginAttempts", async () => {
    const user = await createUser({ failedLoginAttempts: 0 });
    await user.recordFailedLogin(5, 15);
    const updated = await User.findById(user._id);
    expect(updated.failedLoginAttempts).toBe(1);
    expect(updated.lockedUntil).toBeNull();
  });

  test("locks account after reaching maxAttempts", async () => {
    const user = await createUser({ failedLoginAttempts: 4 });
    await user.recordFailedLogin(5, 15);
    const updated = await User.findById(user._id);
    expect(updated.failedLoginAttempts).toBe(5);
    expect(updated.lockedUntil).not.toBeNull();
    expect(new Date(updated.lockedUntil).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("User.resetLoginAttempts()", () => {
  test("resets counter and clears lockedUntil", async () => {
    const user = await createUser({
      failedLoginAttempts: 3,
      lockedUntil: new Date(Date.now() + 60000),
    });
    await user.resetLoginAttempts();
    const updated = await User.findById(user._id);
    expect(updated.failedLoginAttempts).toBe(0);
    expect(updated.lockedUntil).toBeNull();
  });
});

describe("User.isPasswordReused()", () => {
  test("returns false for a new password", async () => {
    const hash = await bcrypt.hash("old_password", 10);
    const user = await createUser({ passwordHistory: [hash] });
    const reused = await user.isPasswordReused("completely_new_password");
    expect(reused).toBe(false);
  });

  test("returns true for a recently used password", async () => {
    const oldPw = "old_password_123";
    const hash  = await bcrypt.hash(oldPw, 10);
    const user  = await createUser({ passwordHistory: [hash] });
    const reused = await user.isPasswordReused(oldPw);
    expect(reused).toBe(true);
  });

  test("checks all 5 history entries", async () => {
    const passwords = ["pw1", "pw2", "pw3", "pw4", "pw5"];
    const hashes    = await Promise.all(passwords.map(p => bcrypt.hash(p, 10)));
    const user = await createUser({ passwordHistory: hashes });
    expect(await user.isPasswordReused("pw3")).toBe(true);
    expect(await user.isPasswordReused("pw_new")).toBe(false);
  });
});

describe("User.addSession()", () => {
  test("adds a session to the sessions array", async () => {
    const user = await createUser({ sessions: [] });
    user.addSession({
      sessionId: "sess-1",
      ip: "127.0.0.1",
      deviceInfo: "Chrome",
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    });
    expect(user.sessions).toHaveLength(1);
  });

  test("evicts oldest session when maxSessions reached", async () => {
    const user = await createUser({ sessions: [] });
    const exp = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    for (let i = 0; i < 5; i++) {
      user.addSession({ sessionId: `sess-${i}`, ip: "127.0.0.1", deviceInfo: "", expiresAt: exp });
    }
    // Add one more
    user.addSession({ sessionId: "sess-new", ip: "127.0.0.1", deviceInfo: "", expiresAt: exp }, 5);
    expect(user.sessions).toHaveLength(5);
    // Oldest (sess-0) should have been evicted
    const ids = user.sessions.map(s => s.sessionId);
    expect(ids).not.toContain("sess-0");
    expect(ids).toContain("sess-new");
  });
});

describe("User.tokenIssuedBeforePasswordChange()", () => {
  test("returns false when passwordChangedAt is null", async () => {
    const user = await createUser({ passwordChangedAt: null });
    expect(user.tokenIssuedBeforePasswordChange(Math.floor(Date.now() / 1000) - 3600)).toBe(false);
  });

  test("returns true when token issued before password change", async () => {
    const user = await createUser({ passwordChangedAt: new Date(Date.now() - 30000) });
    const iatOld = Math.floor((Date.now() - 60000) / 1000);
    expect(user.tokenIssuedBeforePasswordChange(iatOld)).toBe(true);
  });

  test("returns false when token issued after password change", async () => {
    const user = await createUser({ passwordChangedAt: new Date(Date.now() - 60000) });
    const iatNew = Math.floor((Date.now() - 10000) / 1000);
    expect(user.tokenIssuedBeforePasswordChange(iatNew)).toBe(false);
  });
});
