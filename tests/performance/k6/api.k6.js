/**
 * tests/performance/k6/api.k6.js — Mixed API load test.
 *
 * Simulates 100 concurrent authenticated users doing realistic API operations:
 * fetching records, listing modules, querying knowledge base.
 *
 * Pass criteria: p95 < 1000ms, p99 < 2000ms, error rate < 2%.
 *
 * Usage:
 *   k6 run api.k6.js \
 *     --env BASE_URL=https://your-backend.onrender.com \
 *     --env AUTH_TOKEN=<admin_bearer_token>
 */

import http    from "k6/http";
import { check, group, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";
import { randomItem } from "https://jslib.k6.io/k6-utils/1.4.0/index.js";

const errorRate  = new Rate("errors");
const apiTrend   = new Trend("api_duration");

export const options = {
  stages: [
    { duration: "20s", target: 20  },
    { duration: "60s", target: 100 },
    { duration: "120s", target: 100 },
    { duration: "20s", target: 0   },
  ],
  thresholds: {
    http_req_duration: ["p(95)<1000", "p(99)<2000"],
    errors:            ["rate<0.02"],
    http_req_failed:   ["rate<0.02"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:5000";
const TOKEN    = __ENV.AUTH_TOKEN || "replace_with_valid_token";

const HEADERS  = {
  "Content-Type":  "application/json",
  "Authorization": `Bearer ${TOKEN}`,
};

const API_OPERATIONS = [
  () => http.get(`${BASE_URL}/api/records`, { headers: HEADERS }),
  () => http.get(`${BASE_URL}/api/modules`, { headers: HEADERS }),
  () => http.get(`${BASE_URL}/api/knowledge`, { headers: HEADERS }),
  () => http.get(`${BASE_URL}/api/notifications`, { headers: HEADERS }),
  () => http.get(`${BASE_URL}/api/dashboard/summary`, { headers: HEADERS }),
  () => http.get(`${BASE_URL}/api/search?q=faculty`, { headers: HEADERS }),
];

export default function () {
  const operation = randomItem(API_OPERATIONS);

  const start = Date.now();
  const res   = operation();
  apiTrend.add(Date.now() - start);

  const ok = check(res, {
    "no server error":   (r) => r.status < 500,
    "not rate limited":  (r) => r.status !== 429,
    "response < 2s":     (r) => r.timings.duration < 2000,
  });

  errorRate.add(!ok);
  sleep(Math.random() * 2 + 0.5); // 0.5–2.5s think time
}

export function handleSummary(data) {
  return {
    "stdout": JSON.stringify({
      test:           "api-mixed-load-test",
      p95_ms:         data.metrics.http_req_duration?.values?.["p(95)"] || null,
      p99_ms:         data.metrics.http_req_duration?.values?.["p(99)"] || null,
      error_rate:     data.metrics.errors?.values?.rate || 0,
      total_requests: data.metrics.http_reqs?.values?.count || 0,
      vus_max:        data.metrics.vus_max?.values?.max || 0,
      passed:         (data.metrics.http_req_duration?.values?.["p(95)"] || 9999) < 1000,
    }, null, 2) + "\n",
  };
}
