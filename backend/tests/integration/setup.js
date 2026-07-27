/**
 * tests/integration/setup.js — Shared integration test helpers.
 *
 * Connects mongoose once per test file, provides helpers for
 * creating authenticated requests with valid JWT tokens.
 */

const mongoose  = require("mongoose");
const jwt       = require("jsonwebtoken");
const supertest = require("supertest");
const { User }  = require("../../models/User");

const SECRET = process.env.JWT_SECRET || "test_jwt_secret_for_unit_tests_32chars!!";

/** Connect to the in-memory MongoDB (started by globalSetup.js) */
async function connectDB() {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  }
}

/** Disconnect and drop database */
async function cleanupDB() {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
}

/** Clear all collections between tests */
async function clearCollections(...models) {
  await Promise.all(models.map(m => m.deleteMany({})));
}

/**
 * Build a valid JWT for a given user fixture.
 * @param {Object} user — { userId, role, instituteName, username, department, permissions }
 * @param {Object} overrides — additional payload fields
 */
function makeToken(user, overrides = {}) {
  const { randomUUID } = require("crypto");
  return jwt.sign(
    {
      userId:        user.userId,
      _id:           user._id?.toString() || "mongo-id",
      role:          user.role,
      instituteName: user.instituteName || "",
      username:      user.username || "",
      department:    user.department || "",
      permissions:   user.permissions || [],
      sessionId:     "test-session-" + Math.random().toString(36).slice(2),
      jti:           randomUUID(),
      ...overrides,
    },
    SECRET,
    { expiresIn: "1h" }
  );
}

/**
 * Return a supertest agent with Authorization header pre-set.
 */
function authAgent(app, user) {
  const token = makeToken(user);
  return {
    get:    (url)       => supertest(app).get(url).set("Authorization", `Bearer ${token}`),
    post:   (url)       => supertest(app).post(url).set("Authorization", `Bearer ${token}`),
    put:    (url)       => supertest(app).put(url).set("Authorization", `Bearer ${token}`),
    patch:  (url)       => supertest(app).patch(url).set("Authorization", `Bearer ${token}`),
    delete: (url)       => supertest(app).delete(url).set("Authorization", `Bearer ${token}`),
    token,
  };
}

module.exports = { connectDB, cleanupDB, clearCollections, makeToken, authAgent };
