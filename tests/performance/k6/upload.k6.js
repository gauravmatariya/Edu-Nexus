/**
 * tests/performance/k6/upload.k6.js — Document Upload & AI Processing load test.
 *
 * Target: document analysis endpoint under concurrent uploads.
 * Pass criteria: p95 < 2500ms, error rate < 1%.
 *
 * Usage:
 *   k6 run upload.k6.js --env BASE_URL=http://localhost:5000 --env API_KEY=test-key
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const errorRate = new Rate("errors");
const uploadTrend = new Trend("upload_duration");

export const options = {
  stages: [
    { duration: "10s", target: 5 },  // Warm up
    { duration: "20s", target: 15 }, // Ramp to 15 VUs
    { duration: "30s", target: 15 }, // Sustain
    { duration: "10s", target: 0 },  // Ramp down
  ],
  thresholds: {
    http_req_duration: ["p(95)<2500", "p(99)<5000"],
    errors: ["rate<0.01"],
    http_req_failed: ["rate<0.01"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:5000";
const API_KEY = __ENV.API_KEY || "sk-or-v1-test-key";

// Simple PDF header and payload for upload testing
const MINIMAL_PDF_BYTES = [
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
  0x31, 0x20, 0x30, 0x20, 0x6f, 0x62, 0x6a, 0x0a, 0x3c, 0x3c, 0x2f, 0x54, 0x79, 0x70, 0x65,
  0x2f, 0x43, 0x61, 0x74, 0x61, 0x6c, 0x6f, 0x67, 0x2f, 0x50, 0x61, 0x67, 0x65, 0x73, 0x20,
  0x32, 0x20, 0x30, 0x20, 0x52, 0x3e, 0x3e, 0x0a, 0x65, 0x6e, 0x64, 0x6f, 0x62, 0x6a, 0x0a,
  0x32, 0x20, 0x30, 0x20, 0x6f, 0x62, 0x6a, 0x0a, 0x3c, 0x3c, 0x2f, 0x54, 0x79, 0x70, 0x65,
  0x2f, 0x50, 0x61, 0x67, 0x65, 0x73, 0x2f, 0x4b, 0x69, 0x64, 0x73, 0x5b, 0x5d, 0x2f, 0x43,
  0x6f, 0x75, 0x6e, 0x74, 0x20, 0x30, 0x3e, 0x3e, 0x0a, 0x65, 0x6e, 0x64, 0x6f, 0x62, 0x6a,
  0x0a, 0x74, 0x72, 0x61, 0x69, 0x6c, 0x65, 0x72, 0x0a, 0x3c, 0x3c, 0x2f, 0x52, 0x6f, 0x6f,
  0x74, 0x20, 0x31, 0x20, 0x30, 0x20, 0x52, 0x3e, 0x3e, 0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46,
];

export default function () {
  const start = Date.now();

  const data = {
    file: http.file(MINIMAL_PDF_BYTES, "test_document.pdf", "application/pdf"),
  };

  const res = http.post(`${BASE_URL}/api/v1/document/analyze`, data, {
    headers: {
      "x-api-key": API_KEY,
    },
  });

  uploadTrend.add(Date.now() - start);

  const ok = check(res, {
    "status is 200, 401, or 422": (r) =>
      r.status === 200 || r.status === 401 || r.status === 422,
    "no server crash (status < 500)": (r) => r.status < 500,
  });

  errorRate.add(!ok);
  sleep(1);
}

export function handleSummary(data) {
  return {
    "stdout": JSON.stringify(
      {
        test: "upload-load-test",
        p95_ms: data.metrics.http_req_duration?.values?.["p(95)"] || null,
        p99_ms: data.metrics.http_req_duration?.values?.["p(99)"] || null,
        error_rate: data.metrics.errors?.values?.rate || 0,
        total_requests: data.metrics.http_reqs?.values?.count || 0,
        passed: (data.metrics.errors?.values?.rate || 0) < 0.01,
      },
      null,
      2
    ) + "\n",
  };
}
