/**
 * tests/globalSetup.js — Starts MongoDB Memory Server before all tests.
 * URI stored in process.env.MONGO_TEST_URI for Mongoose to connect.
 */

const { MongoMemoryServer } = require("mongodb-memory-server");

let mongod;

module.exports = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_TEST_URI     = mongod.getUri();
  process.env.MONGODB_URI        = mongod.getUri();
  process.env.JWT_SECRET         = "test_jwt_secret_for_unit_tests_32chars!!";
  process.env.JWT_REFRESH_SECRET = "test_refresh_secret_for_unit_tests_32chars!";
  process.env.JWT_EXPIRES_IN     = "15m";
  process.env.JWT_REFRESH_EXPIRES_IN = "7d";
  process.env.NODE_ENV           = "test";
  process.env.LOGIN_RATE_LIMIT_MAX   = "100"; // High limit for tests
  process.env.ACCOUNT_LOCKOUT_AFTER  = "5";
  process.env.ACCOUNT_LOCKOUT_MINS   = "15";
  process.env.MAX_CONCURRENT_SESSIONS = "5";
  process.env.SLOW_REQUEST_MS    = "5000";
  process.env.SLOW_QUERY_MS      = "2000";
  process.env.CB_FAILURE_THRESHOLD = "10";
  process.env.CB_SUCCESS_THRESHOLD = "2";
  process.env.CB_TIMEOUT_MS      = "30000";
  process.env.MAX_CONCURRENT_JOBS = "3";
  process.env.JOB_STALE_TIMEOUT_MS = "600000";
  process.env.BACKUP_RETENTION_DAYS = "30";
  process.env.BACKUP_ENCRYPTION_KEY = "";
  process.env.BACKUP_CRON_SCHEDULE  = "0 2 * * *";
  process.env.PYTHON_AI_URL         = "http://127.0.0.1:8000/api/v1";
  process.env.FRONTEND_URL          = "http://localhost:3000";
  process.env.ALLOWED_ORIGINS       = "http://localhost:3000";
  process.env.PORT                  = "5001";

  // Store server reference for teardown
  global.__MONGOD__ = mongod;
};
