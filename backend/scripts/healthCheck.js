/**
 * scripts/healthCheck.js — Pre-deployment validation script.
 *
 * Checks:
 *  1. MongoDB connectivity
 *  2. Critical collection count (sanity check)
 *  3. AI backend reachability
 *  4. Required environment variables
 *
 * Exit codes:
 *  0 — All healthy
 *  1 — Degraded (AI backend unreachable — non-critical)
 *  2 — Fatal (DB unreachable — cannot start)
 *
 * Usage:
 *   npm run validate
 *   node scripts/healthCheck.js
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const http     = require("http");
const https    = require("https");

const MONGODB_URI    = process.env.MONGODB_URI;
const PYTHON_AI_URL  = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";
const JWT_SECRET     = process.env.JWT_SECRET;

let exitCode = 0;
const results = [];

function pass(check) { results.push({ check, status: "✅ PASS" }); }
function fail(check, msg, fatal = false) {
  results.push({ check, status: fatal ? "❌ FATAL" : "⚠  WARN", message: msg });
  if (fatal && exitCode < 2) exitCode = 2;
  else if (!fatal && exitCode < 1) exitCode = 1;
}

// ── Check 1: Required env vars ────────────────────────────────────────────
function checkEnv() {
  if (!MONGODB_URI)   fail("ENV:MONGODB_URI",  "MONGODB_URI is not set", true);
  else                pass("ENV:MONGODB_URI");

  if (!JWT_SECRET)    fail("ENV:JWT_SECRET",   "JWT_SECRET is not set", true);
  else if (JWT_SECRET === "AcademicPortal_SuperSecretKey_2026!")
                      fail("ENV:JWT_SECRET",   "JWT_SECRET is using insecure default");
  else                pass("ENV:JWT_SECRET");
}

// ── Check 2: MongoDB connection ───────────────────────────────────────────
async function checkMongo() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    const db   = mongoose.connection.db;
    const cols = await db.listCollections().toArray();
    pass(`MONGO:connect (${mongoose.connection.name}, ${cols.length} collections)`);
    await mongoose.disconnect();
  } catch (err) {
    fail("MONGO:connect", err.message, true);
  }
}

// ── Check 3: AI backend ───────────────────────────────────────────────────
function checkAiBackend() {
  return new Promise((resolve) => {
    const url   = `${PYTHON_AI_URL.replace(/\/$/, "")}/health`;
    const proto = url.startsWith("https") ? https : http;
    const req   = proto.get(url, { timeout: 5000 }, (res) => {
      if (res.statusCode < 500) pass(`AI_BACKEND:health (HTTP ${res.statusCode})`);
      else fail("AI_BACKEND:health", `HTTP ${res.statusCode}`);
      resolve();
    });
    req.on("error", (err) => {
      fail("AI_BACKEND:health", `Unreachable — ${err.message}`);
      resolve();
    });
    req.on("timeout", () => {
      fail("AI_BACKEND:health", "Connection timed out (5s)");
      req.destroy();
      resolve();
    });
  });
}

// ── Run all checks ────────────────────────────────────────────────────────
async function main() {
  console.log("\n🔍 EduNexus Pre-Deployment Health Check\n");

  checkEnv();
  if (exitCode < 2) await checkMongo();
  await checkAiBackend();

  // Print results
  console.log("Results:");
  results.forEach(({ check, status, message }) => {
    console.log(`  ${status}  ${check}${message ? ` — ${message}` : ""}`);
  });

  const summary = exitCode === 0 ? "✅ All checks passed — ready to deploy"
    : exitCode === 1 ? "⚠  Degraded — non-critical services unavailable"
    : "❌ Fatal — cannot deploy";

  console.log(`\n${summary}\n`);
  process.exit(exitCode);
}

main().catch((err) => {
  console.error("Health check failed:", err.message);
  process.exit(2);
});
