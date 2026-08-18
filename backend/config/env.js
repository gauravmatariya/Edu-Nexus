/**
 * config/env.js — Central, Zod-validated environment configuration.
 *
 * This module validates ALL environment variables at startup and exports
 * a typed `env` object used throughout the application.
 * If any REQUIRED variable is missing, the process exits immediately
 * with a clear, actionable error message.
 *
 * Usage:
 *   const { env } = require("../config/env");
 *   env.MONGODB_URI  // string — always defined, always valid
 */

require("dotenv").config();
const { z } = require("zod");

  const isProd = process.env.NODE_ENV === "production";
  const envSchema = z.object({
    // ── Server ──────────────────────────────────────────────────────────────
    NODE_ENV:   z.enum(["development", "production", "test"]).default("development"),
    PORT:       z.coerce.number().int().positive().default(5000),

    // ── Database (REQUIRED) ──────────────────────────────────────────────────
    MONGODB_URI: z.string().min(10, "MONGODB_URI must be a valid MongoDB connection string"),

    // ── JWT (REQUIRED) ───────────────────────────────────────────────────────
    JWT_SECRET:         z.string().min(20, "JWT_SECRET must be at least 20 characters"),
    JWT_REFRESH_SECRET: z.string().min(20).default("EduNexus_Refresh_SecretKey_2026!"),
    JWT_EXPIRES_IN:     z.string().default("15m"),
    JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

    // ── CORS ─────────────────────────────────────────────────────────────────
    ALLOWED_ORIGINS: z.string().default("http://localhost:3000,http://127.0.0.1:3000"),
    FRONTEND_URL:    z.string().default("http://localhost:3000"),

    // ── AI Backend ───────────────────────────────────────────────────────────
    PYTHON_AI_URL:       isProd ? z.string().url() : z.string().url().default("http://127.0.0.1:8000/api/v1"),
    KNOWLEDGE_AI_URL:    isProd ? z.string().url() : z.string().url().default("http://127.0.0.1:8000/api/v1/knowledge"),
    COPILOT_AI_URL:      isProd ? z.string().url() : z.string().url().default("http://127.0.0.1:8000/api/v1/copilot"),
    // AI_ENGINE_API_KEY is the shared secret used by ALL proxy routes (chat, copilot, knowledge, autofill, etc.)
    // AI_BACKEND_API_KEY was a duplicate alias — now replaced by the canonical name.
    AI_ENGINE_API_KEY:   z.string().min(16, "AI_ENGINE_API_KEY must be at least 16 characters — set it in your .env file"),

  // ── Queue & Background Jobs ───────────────────────────────────────────────
  MAX_CONCURRENT_JOBS:  z.coerce.number().int().min(1).max(20).default(3),
  JOB_STALE_TIMEOUT_MS: z.coerce.number().int().min(60000).default(600000), // 10 min

  // ── Step 11: Agent Task Worker ────────────────────────────────────────────
  AGENT_TASK_LEASE_MS:              z.coerce.number().int().min(60000).default(300000),   // 5 min lease
  AGENT_TASK_HEARTBEAT_MS:          z.coerce.number().int().min(5000).default(30000),     // 30s heartbeat
  AGENT_TASK_GRACE_PERIOD_MS:       z.coerce.number().int().min(30000).default(120000),   // 2 min before WORKER_LOST
  AGENT_MAX_CONCURRENT_TASKS:       z.coerce.number().int().min(1).max(5).default(2),     // global
  AGENT_MAX_BATCH_CONCURRENCY:      z.coerce.number().int().min(1).max(3).default(1),     // parallel batches
  AGENT_TASK_BATCH_SIZE:            z.coerce.number().int().min(1).max(500).default(50),
  AGENT_TASK_MAX_MODEL_CALLS:       z.coerce.number().int().min(1).default(100),
  AGENT_TASK_MAX_TOOL_CALLS:        z.coerce.number().int().min(1).default(200),
  AGENT_TASK_MAX_RETRIES:           z.coerce.number().int().min(0).max(10).default(3),
  AGENT_TASK_EXPIRY_HOURS:          z.coerce.number().int().min(1).default(2160),         // 90 days completed
  AGENT_TASK_WAITING_EXPIRY_HOURS:  z.coerce.number().int().min(1).default(168),          // 7 days waiting
  // Background classification thresholds
  AGENT_BG_THRESHOLD_RECORDS:       z.coerce.number().int().min(1).default(50),
  AGENT_BG_THRESHOLD_STEPS:         z.coerce.number().int().min(1).default(8),

  // ── Backup ───────────────────────────────────────────────────────────────
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  BACKUP_ENCRYPTION_KEY: z.string().default(""), // If empty, backups are not encrypted
  BACKUP_CRON_SCHEDULE:  z.string().default("0 2 * * *"), // 02:00 UTC daily

  // ── Security ─────────────────────────────────────────────────────────────
  LOGIN_RATE_LIMIT_MAX:  z.coerce.number().int().min(1).default(10), // per minute
  ACCOUNT_LOCKOUT_AFTER: z.coerce.number().int().min(1).default(5),  // failed attempts
  ACCOUNT_LOCKOUT_MINS:  z.coerce.number().int().min(1).default(15),
  MAX_CONCURRENT_SESSIONS: z.coerce.number().int().min(1).default(5),

  // ── Performance ──────────────────────────────────────────────────────────
  SLOW_REQUEST_MS:    z.coerce.number().int().min(100).default(2000),
  SLOW_QUERY_MS:      z.coerce.number().int().min(50).default(500),

  // ── Circuit Breaker ──────────────────────────────────────────────────────
  CB_FAILURE_THRESHOLD: z.coerce.number().int().min(1).default(5),
  CB_SUCCESS_THRESHOLD: z.coerce.number().int().min(1).default(2),
  CB_TIMEOUT_MS:        z.coerce.number().int().min(1000).default(30000),

  // ── External (optional) ──────────────────────────────────────────────────
  GOOGLE_CLIENT_ID:     z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_REDIRECT_URI:  z.string().default(""),
  SPREADSHEET_ID:       z.string().default(""),
  RENDER_EXTERNAL_URL:  z.string().default(""),
});

// ── Parse & Validate ─────────────────────────────────────────────────────
const result = envSchema.safeParse(process.env);

if (!result.success) {
  const issues = result.error.issues
    .map((i) => `  ❌  ${i.path.join(".")} — ${i.message}`)
    .join("\n");
  console.error("\n🚨 STARTUP FAILED — Invalid or missing environment variables:\n");
  console.error(issues);
  console.error("\nCheck your .env file or deployment environment configuration.\n");
  process.exit(2);
}

const env = result.data;

// ── Warn about insecure defaults in production ────────────────────────────
if (env.NODE_ENV === "production") {
  if (env.JWT_SECRET === "AcademicPortal_SuperSecretKey_2026!") {
    console.warn("⚠  [env] JWT_SECRET is using the default insecure value in production!");
  }
  if (!env.BACKUP_ENCRYPTION_KEY) {
    console.warn("⚠  [env] BACKUP_ENCRYPTION_KEY is not set — backups will be unencrypted.");
  }
}

module.exports = { env };
