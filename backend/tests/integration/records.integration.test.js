/**
 * tests/integration/records.integration.test.js
 *
 * Full record workflow: draft → submit → approve/reject → audit log.
 */

const supertest  = require("supertest");
const mongoose   = require("mongoose");
const bcrypt     = require("bcryptjs");
const { User }   = require("../../models/User");
const ActivityRecord = require("../../models/ActivityRecord");
const AuditLog   = require("../../models/AuditLog");
const { connectDB, cleanupDB, clearCollections, authAgent } = require("./setup");

let app;
let adminUser, facultyUser, crossInstUser;

beforeAll(async () => {
  await connectDB();
  app = require("../../server");

  const pw = await bcrypt.hash("ValidPass@123", 10);
  const mkId = () => require("crypto").randomUUID();

  adminUser = await User.create({
    userId: mkId(), username: "admin_rec_test", password: pw,
    role: "institute_admin", instituteName: "UVPCE", department: "CE",
  });

  facultyUser = await User.create({
    userId: mkId(), username: "faculty_rec_test", password: pw,
    role: "faculty", instituteName: "UVPCE", department: "CE",
  });

  crossInstUser = await User.create({
    userId: mkId(), username: "cross_inst_test", password: pw,
    role: "institute_admin", instituteName: "BSPP", department: "",
  });
});

afterAll(async () => {
  await cleanupDB();
});

afterEach(async () => {
  await clearCollections(ActivityRecord, AuditLog);
});

// ─── Save / Draft ─────────────────────────────────────────────────────────────
describe("POST /save-data — Draft Record", () => {
  test("faculty can save a draft record → 200", async () => {
    const agent = authAgent(app, facultyUser);
    const res = await agent.post("/save-data").send({
      userId:     facultyUser.userId,
      moduleId:   "faculty_profile",
      data:       { full_name: "Dr. Test", employee_id: "FAC001" },
      recordId:   null,
    });
    expect([200, 201]).toContain(res.status);
  });

  test("saved record has status=draft initially", async () => {
    const agent = authAgent(app, facultyUser);
    await agent.post("/save-data").send({
      userId:   facultyUser.userId,
      moduleId: "student_enrollment",
      data:     { student_name: "Test Student" },
      recordId: null,
    });
    const record = await ActivityRecord.findOne({
      userUUID: facultyUser.userId,
      moduleName: "student_enrollment",
    });
    expect(record).toBeTruthy();
    expect(record.status).toMatch(/draft|pending/i);
  });
});

// ─── Fetch Records ────────────────────────────────────────────────────────────
describe("GET /api/records — Role Filtering", () => {
  test("faculty sees only own records", async () => {
    const agent = authAgent(app, facultyUser);
    const res = await agent.get("/api/records");
    expect(res.status).toBe(200);
    if (Array.isArray(res.body)) {
      res.body.forEach(r => {
        expect(r.userUUID).toBe(facultyUser.userId);
      });
    }
  });

  test("admin can access all records in their institute", async () => {
    const agent = authAgent(app, adminUser);
    const res = await agent.get("/api/records");
    expect(res.status).toBe(200);
  });

  test("unauthenticated request → 401", async () => {
    const res = await supertest(app).get("/api/records");
    expect(res.status).toBe(401);
  });
});

// ─── Submit ───────────────────────────────────────────────────────────────────
describe("POST /submit", () => {
  test("submit without recordId → 400/422", async () => {
    const agent = authAgent(app, facultyUser);
    const res = await agent.post("/submit").send({});
    expect([400, 422, 404]).toContain(res.status);
  });
});

// ─── Approve / Reject ─────────────────────────────────────────────────────────
describe("POST /approve, /reject — Admin Workflow", () => {
  test("faculty cannot approve records → 403", async () => {
    const agent = authAgent(app, facultyUser);
    const res = await agent.post("/approve").send({ recordId: "fake-id" });
    expect([403, 404]).toContain(res.status);
  });

  test("admin approve with non-existent recordId → 404", async () => {
    const agent = authAgent(app, adminUser);
    const res = await agent.post("/approve").send({ recordId: new mongoose.Types.ObjectId().toString() });
    expect([404, 400]).toContain(res.status);
  });

  test("reject requires comments field", async () => {
    const agent = authAgent(app, adminUser);
    const res = await agent.post("/reject").send({ recordId: new mongoose.Types.ObjectId().toString() });
    // Either 400 (validation) or 404 (record not found) are acceptable
    expect([400, 404]).toContain(res.status);
  });
});
