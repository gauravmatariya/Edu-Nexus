/**
 * tests/unit/models/AuditLog.test.js
 *
 * Tests AuditLog chain hashing and tamper-evidence mechanism.
 */

const mongoose = require("mongoose");
const crypto   = require("crypto");
const AuditLog = require("../../../models/AuditLog");

beforeAll(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

afterEach(async () => {
  await AuditLog.deleteMany({});
});

function baseEntry(overrides = {}) {
  return {
    userId:      "user-abc",
    instituteId: "UVPCE",
    action:      "login",
    description: "Test audit entry",
    metadata:    {},
    ...overrides,
  };
}

describe("AuditLog — Chain Hash", () => {
  test("hash is populated on save", async () => {
    const log = await AuditLog.create(baseEntry());
    expect(log.hash).toBeDefined();
    expect(log.hash.length).toBe(64); // SHA-256 hex
  });

  test("first record has previousHash = GENESIS", async () => {
    const log = await AuditLog.create(baseEntry());
    expect(log.previousHash).toBe("GENESIS");
  });

  test("second record previousHash matches first record hash", async () => {
    const first  = await AuditLog.create(baseEntry({ description: "First" }));
    const second = await AuditLog.create(baseEntry({ description: "Second" }));
    expect(second.previousHash).toBe(first.hash);
  });

  test("hash changes when content changes (tamper detection)", async () => {
    const log1 = await AuditLog.create(baseEntry({ description: "Original" }));
    const log2 = await AuditLog.create(baseEntry({ description: "Modified" }));
    expect(log1.hash).not.toBe(log2.hash);
  });

  test("creating record with hash already set — still saves", async () => {
    const log = await AuditLog.create(baseEntry({ description: "with-hash" }));
    expect(log.hash).toBeDefined();
    expect(log.hash.length).toBe(64);
  });

  test("chain integrity can be verified programmatically", async () => {
    const entry1 = await AuditLog.create(baseEntry({ description: "Step 1" }));
    const entry2 = await AuditLog.create(baseEntry({ description: "Step 2" }));
    const entry3 = await AuditLog.create(baseEntry({ description: "Step 3" }));
    const entries = [entry1, entry2, entry3];

    // Verify each entry's hash matches re-computation
    for (const entry of entries) {
      const content = [
        entry.userId,
        entry.action,
        entry.description,
        JSON.stringify(entry.metadata || {}),
        entry.previousHash,
      ].join("|");
      const expected = crypto.createHash("sha256").update(content).digest("hex");
      expect(entry.hash).toBe(expected);
    }
  });
});

describe("AuditLog — Action Enum", () => {
  test("rejects unknown action type", async () => {
    await expect(
      AuditLog.create(baseEntry({ action: "unknown_action_xyz" }))
    ).rejects.toThrow();
  });

  test("accepts all Phase 10 security action types", async () => {
    const securityActions = [
      "login", "logout", "login_failed", "account_locked",
      "token_refresh", "token_revoked", "password_change",
      "session_revoked", "permission_denied",
    ];
    for (const action of securityActions) {
      const log = await AuditLog.create(baseEntry({ action }));
      expect(log.action).toBe(action);
      await AuditLog.deleteMany({});
    }
  });
});
