/**
 * config/startupDiagnostics.js — Safe production startup summary.
 *
 * Step 12: Startup Diagnostics.
 *
 * Prints a safe, human-readable configuration summary at server startup.
 * NEVER prints secret values — only presence/absence and safe metadata.
 *
 * Usage:
 *   const { printStartupDiagnostics } = require("./config/startupDiagnostics");
 *   printStartupDiagnostics(); // Call once after env is loaded
 */

"use strict";

const { env } = require("./env");

// ── Helpers ───────────────────────────────────────────────────────────────
function hasValue(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function yesNo(val) {
  return hasValue(val) ? "✅ yes" : "❌ NOT SET";
}

function providerStatus(keyVal, label) {
  const configured = hasValue(keyVal);
  return `  ${label.padEnd(30)} ${configured ? "✅ configured" : "⚠  NOT configured (provider unavailable)"}`;
}

function limitLine(label, value, unit = "") {
  return `  ${label.padEnd(38)} ${value}${unit ? " " + unit : ""}`;
}

// ── Main diagnostic printer ───────────────────────────────────────────────
function printStartupDiagnostics() {
  const lines = [];
  lines.push("");
  lines.push("╔══════════════════════════════════════════════════════════════╗");
  lines.push("║          EduNexus Master Copilot — Startup Diagnostics       ║");
  lines.push("╚══════════════════════════════════════════════════════════════╝");
  lines.push("");

  // ── Environment ──────────────────────────────────────────────────────
  lines.push("── Environment ─────────────────────────────────────────────────");
  lines.push(`  NODE_ENV                              ${env.NODE_ENV}`);
  lines.push(`  PORT                                  ${env.PORT}`);
  lines.push(`  MONGODB_URI configured                ${yesNo(env.MONGODB_URI)}`);
  lines.push(`  JWT_SECRET configured                 ${yesNo(env.JWT_SECRET)}`);
  lines.push(`  JWT_REFRESH_SECRET configured          ${yesNo(env.JWT_REFRESH_SECRET)}`);
  lines.push(`  FRONTEND_URL                          ${env.FRONTEND_URL}`);
  lines.push(`  ALLOWED_ORIGINS                       ${env.ALLOWED_ORIGINS}`);
  lines.push("");

  // ── AI Backend ───────────────────────────────────────────────────────
  lines.push("── AI Backend ──────────────────────────────────────────────────");
  lines.push(`  PYTHON_AI_URL                         ${env.PYTHON_AI_URL}`);
  lines.push(`  AI_ENGINE_API_KEY configured          ${yesNo(env.AI_ENGINE_API_KEY)}`);
  lines.push("");

  // ── Provider Keys (presence only, no values) ─────────────────────────
  lines.push("── AI Provider Keys ────────────────────────────────────────────");
  lines.push(providerStatus(process.env.GEMINI_API_KEY,       "GEMINI_API_KEY"));
  lines.push(providerStatus(process.env.GROQ_API_KEY,         "GROQ_API_KEY"));
  lines.push(providerStatus(process.env.NVIDIA_API_KEY,       "NVIDIA_API_KEY"));
  lines.push(providerStatus(process.env.OPENROUTER_API_KEY,   "OPENROUTER_API_KEY"));
  lines.push(providerStatus(process.env.DEEPSEEK_API_KEY,     "DEEPSEEK_API_KEY"));
  lines.push("");

  // ── Agent Task Limits ─────────────────────────────────────────────────
  lines.push("── Agent Task Limits ───────────────────────────────────────────");
  lines.push(limitLine("AGENT_MAX_CONCURRENT_TASKS",       env.AGENT_MAX_CONCURRENT_TASKS));
  lines.push(limitLine("AGENT_TASK_BATCH_SIZE",            env.AGENT_TASK_BATCH_SIZE));
  lines.push(limitLine("AGENT_TASK_MAX_MODEL_CALLS",       env.AGENT_TASK_MAX_MODEL_CALLS));
  lines.push(limitLine("AGENT_TASK_MAX_TOOL_CALLS",        env.AGENT_TASK_MAX_TOOL_CALLS));
  lines.push(limitLine("AGENT_TASK_MAX_RETRIES",           env.AGENT_TASK_MAX_RETRIES));
  lines.push(limitLine("AGENT_TASK_LEASE_MS",              env.AGENT_TASK_LEASE_MS, "ms"));
  lines.push(limitLine("AGENT_TASK_HEARTBEAT_MS",          env.AGENT_TASK_HEARTBEAT_MS, "ms"));
  lines.push(limitLine("AGENT_BG_THRESHOLD_RECORDS",       env.AGENT_BG_THRESHOLD_RECORDS));
  lines.push("");

  // ── Security ─────────────────────────────────────────────────────────
  lines.push("── Security ────────────────────────────────────────────────────");
  lines.push(limitLine("LOGIN_RATE_LIMIT_MAX",             env.LOGIN_RATE_LIMIT_MAX, "req/min"));
  lines.push(limitLine("ACCOUNT_LOCKOUT_AFTER",            env.ACCOUNT_LOCKOUT_AFTER, "failures"));
  lines.push(limitLine("ACCOUNT_LOCKOUT_MINS",             env.ACCOUNT_LOCKOUT_MINS, "min"));
  lines.push(limitLine("CB_FAILURE_THRESHOLD",             env.CB_FAILURE_THRESHOLD, "failures"));
  lines.push(limitLine("CB_TIMEOUT_MS",                    env.CB_TIMEOUT_MS, "ms"));
  lines.push("");

  // ── Performance ──────────────────────────────────────────────────────
  lines.push("── Performance ─────────────────────────────────────────────────");
  lines.push(limitLine("SLOW_REQUEST_MS",                  env.SLOW_REQUEST_MS, "ms"));
  lines.push(limitLine("SLOW_QUERY_MS",                    env.SLOW_QUERY_MS, "ms"));
  lines.push(limitLine("MAX_CONCURRENT_JOBS",              env.MAX_CONCURRENT_JOBS));
  lines.push("");

  // ── Production Warnings ───────────────────────────────────────────────
  if (env.NODE_ENV === "production") {
    lines.push("── Production Checks ───────────────────────────────────────────");
    const warnings = [];

    if (!hasValue(process.env.GEMINI_API_KEY) && !hasValue(process.env.GROQ_API_KEY)) {
      warnings.push("⚠  No AI provider keys set — AI features will be unavailable");
    }
    if (!hasValue(process.env.GEMINI_API_KEY) && !hasValue(process.env.GROQ_API_KEY) &&
        !hasValue(process.env.NVIDIA_API_KEY)  && !hasValue(process.env.OPENROUTER_API_KEY)) {
      warnings.push("🔴 CRITICAL: No AI provider configured — all AI requests will fail");
    }
    if (!env.BACKUP_ENCRYPTION_KEY) {
      warnings.push("⚠  BACKUP_ENCRYPTION_KEY not set — backups are unencrypted");
    }
    if (env.JWT_SECRET === "AcademicPortal_SuperSecretKey_2026!") {
      warnings.push("🔴 CRITICAL: JWT_SECRET is using insecure default value!");
    }
    if (!hasValue(env.RENDER_EXTERNAL_URL)) {
      warnings.push("ℹ  RENDER_EXTERNAL_URL not set — health probe may not work externally");
    }

    if (warnings.length === 0) {
      lines.push("  ✅ All production checks passed");
    } else {
      warnings.forEach(w => lines.push(`  ${w}`));
    }
    lines.push("");
  }

  lines.push("════════════════════════════════════════════════════════════════");
  lines.push("");

  // Print to stdout (not logger — avoids redaction of the key names themselves)
  console.log(lines.join("\n"));
}

module.exports = { printStartupDiagnostics };
