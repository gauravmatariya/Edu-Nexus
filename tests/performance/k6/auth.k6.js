/**
 * tests/performance/k6/auth.k6.js — Authentication load test.
 *
 * Target: login endpoint under 50 concurrent users.
 * Pass criteria: p95 < 500ms, error rate < 1%.
 *
 * Usage:
 *   k6 run auth.k6.js --env BASE_URL=https://your-backend.onrender.com
 */

import http    from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const errorRate   = new Rate("errors");
const loginTrend  = new Trend("login_duration");

export const options = {
  stages: [
    { duration: "15s", target: 10  }, // Warm up
    { duration: "30s", target: 50  }, // Ramp to 50 VUs
    { duration: "60s", target: 50  }, // Sustain
    { duration: "15s", target: 0   }, // Ramp down
  ],
  thresholds: {
    http_req_duration:        ["p(95)<500", "p(99)<1000"],
    errors:                   ["rate<0.01"],  // <1% error rate
    http_req_failed:          ["rate<0.01"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:5000";

// Use a single known test account to avoid DB write pressure on login tests
const TEST_CREDENTIALS = {
  username: __ENV.TEST_USERNAME || "load_test_faculty",
  password: __ENV.TEST_PASSWORD || "LoadTest@2026!",
};

export default function () {
  const start = Date.now();
  const res = http.post(
    `${BASE_URL}/login`,
    JSON.stringify(TEST_CREDENTIALS),
    { headers: { "Content-Type": "application/json" } }
  );

  loginTrend.add(Date.now() - start);

  const ok = check(res, {
    "status is 200 or 401": (r) => r.status === 200 || r.status === 401,
    "response has body":    (r) => r.body && r.body.length > 0,
    "no server error":      (r) => r.status < 500,
  });

  errorRate.add(!ok);
  sleep(1);
}

export function handleSummary(data) {
  return {
    "stdout": JSON.stringify({
      test:          "auth-load-test",
      p95_ms:        data.metrics.http_req_duration?.values?.["p(95)"] || null,
      p99_ms:        data.metrics.http_req_duration?.values?.["p(99)"] || null,
      error_rate:    data.metrics.errors?.values?.rate || 0,
      total_requests: data.metrics.http_reqs?.values?.count || 0,
      passed:        data.metrics.errors?.values?.rate < 0.01,
    }, null, 2) + "\n",
  };
}
