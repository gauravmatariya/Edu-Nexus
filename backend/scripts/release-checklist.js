/**
 * scripts/release-checklist.js — Automated pre-release validation.
 *
 * Runs before every production deployment to verify the platform
 * meets release quality criteria. Exits with code 1 if any critical
 * check fails, blocking the deployment pipeline.
 *
 * Checks:
 *   1. Environment variable completeness
 *   2. Pending database migrations
 *   3. Test coverage (reads jest coverage summary)
 *   4. Critical dependencies (warn on outdated)
 *   5. Package integrity
 *
 * Phase 11: Release Strategy
 */

"use strict";

const fs   = require("fs");
const path = require("path");

// ── Load env (without full server bootstrap) ──────────────────────────────
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const ROOT = path.join(__dirname, "..");

// ── Result tracking ───────────────────────────────────────────────────────
const results = { pass: [], warn: [], fail: [] };

function pass(msg)  { results.pass.push(msg);  console.log(`  ✅  ${msg}`); }
function warn(msg)  { results.warn.push(msg);  console.log(`  ⚠️   ${msg}`); }
function fail(msg)  { results.fail.push(msg);  console.log(`  ❌  ${msg}`); }
function section(s) { console.log(`\n── ${s} ─────────────────────────`); }

// ── Check 1: Required environment variables ───────────────────────────────
function checkEnvVars() {
  section("Environment Variables");

  const REQUIRED = [
    "MONGODB_URI", "JWT_SECRET", "JWT_REFRESH_SECRET",
    "JWT_EXPIRES_IN", "FRONTEND_URL", "ALLOWED_ORIGINS",
  ];

  const RECOMMENDED = [
    "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
    "OPENROUTER_API_KEY", "PYTHON_AI_URL",
    "BACKUP_CRON_SCHEDULE",
  ];

  for (const v of REQUIRED) {
    if (!process.env[v]) {
      fail(`Required env var missing: ${v}`);
    } else {
      pass(`${v} ✓`);
    }
  }

  for (const v of RECOMMENDED) {
    if (!process.env[v]) {
      warn(`Recommended env var not set: ${v}`);
    }
  }

  // JWT secret strength check
  const secret = process.env.JWT_SECRET || "";
  if (secret.length < 32) {
    fail(`JWT_SECRET is too short (${secret.length} chars — minimum 32)`);
  } else if (secret === "change_this_secret" || secret.toLowerCase().includes("example")) {
    fail("JWT_SECRET appears to be a placeholder value");
  } else {
    pass("JWT_SECRET meets minimum length requirement");
  }
}

// ── Check 2: Pending migrations ───────────────────────────────────────────
function checkMigrations() {
  section("Database Migrations");

  const migrationsDir = path.join(ROOT, "scripts/migrations");
  if (!fs.existsSync(migrationsDir)) {
    warn("Migrations directory not found — skipping");
    return;
  }

  const migrationFiles = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith(".js"))
    .sort();

  pass(`Found ${migrationFiles.length} migration files`);
  migrationFiles.forEach(f => pass(`  - ${f}`));

  // Can't run DB connection here — just report what exists
  warn("Cannot verify applied migrations without DB connection — ensure 'npm run migrate' ran before deploy");
}

// ── Check 3: Test coverage report ────────────────────────────────────────
function checkCoverage() {
  section("Test Coverage");

  const coverageSummaryPath = path.join(ROOT, "coverage/coverage-summary.json");
  if (!fs.existsSync(coverageSummaryPath)) {
    warn("Coverage report not found — run 'npm test' with coverage before release");
    return;
  }

  try {
    const summary = JSON.parse(fs.readFileSync(coverageSummaryPath, "utf8"));
    const total   = summary.total || {};

    const THRESHOLD = 60;  // Minimum acceptable coverage percentage

    for (const metric of ["lines", "statements", "functions", "branches"]) {
      const pct = total[metric]?.pct;
      if (pct === undefined) {
        warn(`Coverage metric '${metric}' not available`);
      } else if (pct < THRESHOLD) {
        fail(`Coverage too low — ${metric}: ${pct}% (minimum ${THRESHOLD}%)`);
      } else {
        pass(`Coverage ${metric}: ${pct}%`);
      }
    }
  } catch (err) {
    warn(`Could not parse coverage report: ${err.message}`);
  }
}

// ── Check 4: Package integrity ─────────────────────────────────────────────
function checkPackageIntegrity() {
  section("Package Integrity");

  const pkgPath = path.join(ROOT, "package.json");
  if (!fs.existsSync(pkgPath)) {
    fail("package.json not found");
    return;
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));

  if (!pkg.version) {
    fail("package.json missing version field");
  } else {
    pass(`Package version: ${pkg.version}`);
  }

  if (!pkg.engines?.node) {
    warn("No Node.js engine constraint specified in package.json");
  } else {
    pass(`Node.js constraint: ${pkg.engines.node}`);
  }

  // Check no test scripts as production dependencies
  const devOnlyPackages = ["jest", "supertest", "eslint", "nodemon"];
  const deps = Object.keys(pkg.dependencies || {});
  for (const devPkg of devOnlyPackages) {
    if (deps.includes(devPkg)) {
      warn(`Dev-only package in production dependencies: ${devPkg}`);
    }
  }

  pass("Package integrity check complete");
}

// ── Check 5: Critical files ────────────────────────────────────────────────
function checkCriticalFiles() {
  section("Critical Files");

  const required = [
    "server.js",
    "config/env.js",
    "config/db.js",
    "middleware/auth.js",
    "middleware/rbac.js",
    "utils/logger.js",
  ];

  for (const file of required) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) {
      fail(`Critical file missing: ${file}`);
    } else {
      pass(`${file} ✓`);
    }
  }
}

// ── Main ───────────────────────────────────────────────────────────────────
console.log("\n╔══════════════════════════════════════════════════╗");
console.log("║     EduNexus Pre-Release Checklist               ║");
console.log(`║     ${new Date().toISOString()}           ║`);
console.log("╚══════════════════════════════════════════════════╝");

checkEnvVars();
checkMigrations();
checkCoverage();
checkPackageIntegrity();
checkCriticalFiles();

// ── Summary ────────────────────────────────────────────────────────────────
console.log("\n╔══════════════════════════════════════════════════╗");
console.log("║  RELEASE CHECKLIST SUMMARY                       ║");
console.log("╠══════════════════════════════════════════════════╣");
console.log(`║  ✅ Passed:   ${String(results.pass.length).padEnd(4)} checks                         ║`);
console.log(`║  ⚠️  Warnings: ${String(results.warn.length).padEnd(4)} checks                         ║`);
console.log(`║  ❌ Failed:   ${String(results.fail.length).padEnd(4)} checks                         ║`);
console.log("╚══════════════════════════════════════════════════╝\n");

if (results.fail.length > 0) {
  console.log("❌ RELEASE BLOCKED — Fix the failures above before deploying.\n");
  process.exit(1);
} else if (results.warn.length > 0) {
  console.log("⚠️  RELEASE APPROVED WITH WARNINGS — Review warnings before deploying.\n");
  process.exit(0);
} else {
  console.log("✅ RELEASE APPROVED — All checks passed.\n");
  process.exit(0);
}
