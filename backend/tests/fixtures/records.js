/**
 * tests/fixtures/records.js — Realistic test record fixtures for EduNexus Data Manager.
 *
 * Usage:
 *   const { records, sampleRecord } = require("../fixtures/records");
 */

const crypto = require("crypto");

const sampleRecord = {
  recordId: crypto.randomUUID(),
  moduleId: "faculty_module_v1",
  userId: "user_faculty_01",
  department: "Computer Engineering",
  instituteName: "EduNexus University",
  data: {
    fullName: "Dr. Faculty Member",
    email: "faculty@edunexus.test",
    designation: "Professor",
    experienceYears: 12,
    publicationsCount: 24,
  },
  status: "verified",
  validationErrors: [],
  history: [
    {
      action: "CREATED",
      userId: "user_faculty_01",
      timestamp: new Date().toISOString(),
      details: "Initial submission",
    },
    {
      action: "VERIFIED",
      userId: "admin_test_01",
      timestamp: new Date().toISOString(),
      details: "Verified by department admin",
    },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const records = {
  verifiedFacultyRecord: {
    ...sampleRecord,
    recordId: crypto.randomUUID(),
    status: "verified",
  },
  pendingFacultyRecord: {
    ...sampleRecord,
    recordId: crypto.randomUUID(),
    status: "pending",
    data: {
      ...sampleRecord.data,
      fullName: "Dr. Junior Faculty",
      experienceYears: 2,
      publicationsCount: 4,
    },
  },
  rejectedFacultyRecord: {
    ...sampleRecord,
    recordId: crypto.randomUUID(),
    status: "rejected",
    validationErrors: ["Missing proof of publication"],
  },
};

module.exports = {
  records,
  sampleRecord,
};
