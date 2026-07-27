/**
 * tests/enterprise/load-scenarios.js — Enterprise load & performance scenarios.
 *
 * Uses Node.js built-in http module (no external dependencies) to simulate
 * concurrent load on the EduNexus platform. Measures latency, throughput,
 * and error rates under representative institutional workloads.
 *
 * Usage:
 *   BACKEND_URL=https://your-backend.onrender.com \
 *   ADMIN_TOKEN=<token> \
 *   node tests/enterprise/load-scenarios.js
 *
 * Phase 11: Enterprise Acceptance
 */

"use strict";

const http  = require("http");
const https = require("https");
const url   = require("url");

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:5000";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const BASE        = url.parse(BACKEND_URL);
const PROTO       = BASE.protocol === "https:" ? https : http;

// ── HTTP helper ────────────────────────────────────────────────────────────
function request(path, method = "GET", body = null) {
  return new Promise((resolve) => {
    const start = Date.now();
    const opts  = {
      hostname: BASE.hostname,
      port:     BASE.port || (BASE.protocol === "https:" ? 443 : 80),
      path,
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization:  `Bearer ${ADMIN_TOKEN}`,
      },
    };

    const req = PROTO.request(opts, (res) => {
      let data = "";
      res.on("data", c => data += c);
      res.on("end", () => {
        resolve({
          status:     res.statusCode,
          durationMs: Date.now() - start,
          ok:         res.statusCode >= 200 && res.statusCode < 300,
        });
      });
    });

    req.on("error", () => {
      resolve({ status: 0, durationMs: Date.now() - start, ok: false });
    });

    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// ── Concurrency helper ─────────────────────────────────────────────────────
async function runConcurrent(name, fn, concurrency, totalRequests) {
  const results = { success: 0, failed: 0, latencies: [] };
  const batches  = Math.ceil(totalRequests / concurrency);

  console.log(`\n  Running: ${name}`);
  console.log(`  Concurrency: ${concurrency}, Total: ${totalRequests}`);

  const startTime = Date.now();

  for (let b = 0; b < batches; b++) {
    const batchSize = Math.min(concurrency, totalRequests - b * concurrency);
    const batch = Array.from({ length: batchSize }, () => fn());
    const responses = await Promise.all(batch);

    for (const r of responses) {
      if (r.ok) results.success++;
      else       results.failed++;
      results.latencies.push(r.durationMs);
    }

    // Progress
    process.stdout.write(`\r  Progress: ${((b + 1) / batches * 100).toFixed(0)}%  `);
  }

  const totalMs  = Date.now() - startTime;
  const sorted   = results.latencies.slice().sort((a, b) => a - b);
  const p50      = sorted[Math.floor(sorted.length * 0.5)] || 0;
  const p95      = sorted[Math.floor(sorted.length * 0.95)] || 0;
  const p99      = sorted[Math.floor(sorted.length * 0.99)] || 0;
  const avgMs    = results.latencies.reduce((a, b) => a + b, 0) / results.latencies.length;
  const rps      = Math.round(totalRequests / (totalMs / 1000));
  const errorRate = (results.failed / totalRequests * 100).toFixed(1);

  console.log(`\n  ─────────────────────────────`);
  console.log(`  Total:    ${totalRequests} requests in ${totalMs}ms`);
  console.log(`  RPS:      ${rps}/s`);
  console.log(`  Success:  ${results.success} | Failed: ${results.failed} (${errorRate}%)`);
  console.log(`  Latency:  avg=${Math.round(avgMs)}ms  p50=${p50}ms  p95=${p95}ms  p99=${p99}ms`);

  // Acceptance thresholds
  const thresholds = {
    errorRate:   5,     // < 5% errors
    p95Latency:  2000,  // p95 < 2000ms
    p99Latency:  5000,  // p99 < 5000ms
  };

  const passed =
    parseFloat(errorRate) < thresholds.errorRate &&
    p95 < thresholds.p95Latency &&
    p99 < thresholds.p99Latency;

  console.log(`  Result:   ${passed ? "✅ PASS" : "❌ FAIL"}`);
  if (!passed) {
    if (parseFloat(errorRate) >= thresholds.errorRate) console.log(`    ⚠ Error rate ${errorRate}% exceeds ${thresholds.errorRate}%`);
    if (p95 >= thresholds.p95Latency) console.log(`    ⚠ p95 latency ${p95}ms exceeds ${thresholds.p95Latency}ms`);
  }

  return { name, passed, rps, avgMs, p50, p95, p99, errorRate };
}

// ── Load Scenarios ─────────────────────────────────────────────────────────

/**
 * Scenario 1: Liveness probe under load (cold-start check).
 * Simulates cloud platform health checking the service.
 */
async function scenarioHealthCheck() {
  return runConcurrent(
    "Health Check Throughput",
    () => request("/health"),
    20,   // 20 concurrent
    200   // 200 total
  );
}

/**
 * Scenario 2: Authenticated read (Knowledge Base listing).
 * Simulates 50 concurrent users browsing records simultaneously.
 */
async function scenarioAuthenticatedReads() {
  return runConcurrent(
    "Authenticated API Reads (KB listing)",
    () => request("/api/records?page=1&limit=10"),
    50,   // 50 concurrent
    500   // 500 total
  );
}

/**
 * Scenario 3: Admin health dashboard (aggregate query).
 * Simulates ops team monitoring.
 */
async function scenarioHealthDashboard() {
  return runConcurrent(
    "Health Dashboard (aggregate query)",
    () => request("/api/health/dashboard"),
    10,   // 10 concurrent (admin operations)
    50    // 50 total
  );
}

/**
 * Scenario 4: Mixed read/write (realistic institutional workload).
 * Alternates between reads (80%) and writes (20%).
 */
async function scenarioMixedWorkload() {
  let i = 0;
  return runConcurrent(
    "Mixed Read/Write Workload (80/20)",
    () => {
      i++;
      if (i % 5 === 0) {
        // 20% write: create maintenance recommendation trigger
        return request("/api/maintenance/run", "POST");
      }
      // 80% read
      return request("/api/records?page=1&limit=5");
    },
    30,
    300
  );
}

/**
 * Scenario 5: Feature flag evaluation throughput.
 * Simulates multiple users checking feature flags per request.
 */
async function scenarioFeatureFlags() {
  return runConcurrent(
    "Feature Flag Evaluation",
    () => request("/api/features/institution_onboarding_wizard"),
    25,
    250
  );
}

// ── Main runner ────────────────────────────────────────────────────────────
async function main() {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║   EduNexus Enterprise Load Scenarios                     ║");
  console.log(`║   Target: ${BACKEND_URL.padEnd(44)}║`);
  console.log(`║   ${new Date().toISOString()}                       ║`);
  console.log("╚══════════════════════════════════════════════════════════╝");

  if (!ADMIN_TOKEN) {
    console.warn("\n⚠️  ADMIN_TOKEN not set — authenticated routes will return 401");
    console.warn("   Set ADMIN_TOKEN env var with a valid admin JWT\n");
  }

  const scenarios = [
    scenarioHealthCheck,
    scenarioAuthenticatedReads,
    scenarioHealthDashboard,
    scenarioMixedWorkload,
    scenarioFeatureFlags,
  ];

  const results = [];
  for (const scenario of scenarios) {
    try {
      const result = await scenario();
      results.push(result);
    } catch (err) {
      console.error(`\n  ❌ Scenario error: ${err.message}`);
    }
  }

  // Summary table
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║   LOAD TEST SUMMARY                                      ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  let allPassed = true;
  for (const r of results) {
    const icon = r.passed ? "✅" : "❌";
    console.log(`║  ${icon}  ${r.name.slice(0, 40).padEnd(40)}  ${r.passed ? "PASS" : "FAIL"} ║`);
    if (!r.passed) allPassed = false;
  }
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║  Overall: ${allPassed ? "ALL SCENARIOS PASSED ✅" : "SOME SCENARIOS FAILED ❌"}                          ║`);
  console.log("╚══════════════════════════════════════════════════════════╝\n");

  process.exit(allPassed ? 0 : 1);
}

main().catch(err => {
  console.error("Load test runner error:", err);
  process.exit(1);
});
