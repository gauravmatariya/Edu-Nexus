/**
 * tests/__mocks__/env.mock.js — Mock for config/env.js in unit tests.
 * Prevents Zod validation from running against missing env vars.
 */

const env = {
  NODE_ENV:              "test",
  PORT:                  5001,
  MONGODB_URI:           process.env.MONGODB_URI || "mongodb://localhost:27017/edunexus_test",
  JWT_SECRET:            "test_jwt_secret_for_unit_tests_32chars!!",
  JWT_REFRESH_SECRET:    "test_refresh_secret_for_unit_tests_32chars!",
  JWT_EXPIRES_IN:        "15m",
  JWT_REFRESH_EXPIRES_IN:"7d",
  ALLOWED_ORIGINS:       "http://localhost:3000",
  FRONTEND_URL:          "http://localhost:3000",
  PYTHON_AI_URL:         "http://127.0.0.1:8000/api/v1",
  KNOWLEDGE_AI_URL:      "http://127.0.0.1:8000/api/v1/knowledge",
  COPILOT_AI_URL:        "http://127.0.0.1:8000/api/v1/copilot",
  AI_BACKEND_API_KEY:    "test-api-key",
  MAX_CONCURRENT_JOBS:   3,
  JOB_STALE_TIMEOUT_MS:  600000,
  BACKUP_RETENTION_DAYS: 30,
  BACKUP_ENCRYPTION_KEY: "",
  BACKUP_CRON_SCHEDULE:  "0 2 * * *",
  LOGIN_RATE_LIMIT_MAX:  100,
  ACCOUNT_LOCKOUT_AFTER: 5,
  ACCOUNT_LOCKOUT_MINS:  15,
  MAX_CONCURRENT_SESSIONS: 5,
  SLOW_REQUEST_MS:       5000,
  SLOW_QUERY_MS:         2000,
  CB_FAILURE_THRESHOLD:  10,
  CB_SUCCESS_THRESHOLD:  2,
  CB_TIMEOUT_MS:         30000,
  RENDER_EXTERNAL_URL:   "",
  GOOGLE_CLIENT_ID:      "",
  GOOGLE_CLIENT_SECRET:  "",
  GOOGLE_REDIRECT_URI:   "",
  SPREADSHEET_ID:        "",
};

module.exports = { env };
