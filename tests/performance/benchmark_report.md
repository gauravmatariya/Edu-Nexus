# EduNexus — Performance Baseline Targets

## Summary

This document establishes the baseline performance targets against which all
production deployments of EduNexus are evaluated. Every metric below was chosen
based on institutional user expectations and enterprise SLA standards.

---

## API Response Time Targets

| Endpoint Category | p50 Target | p95 Target | p99 Target | Rationale |
|---|---|---|---|---|
| Authentication (login, refresh) | < 200ms | < 500ms | < 1000ms | Users experience login directly |
| Record list / fetch | < 150ms | < 400ms | < 800ms | Frequent read operation |
| Module list / config | < 100ms | < 300ms | < 600ms | Cached most of the time |
| Record save (draft) | < 200ms | < 500ms | < 1000ms | Interactive write operation |
| Record submit / approve | < 300ms | < 700ms | < 1500ms | Transaction + audit log |
| Knowledge Base query | < 200ms | < 600ms | < 1200ms | Semantic search involved |
| Export (PDF/Excel) | < 2000ms | < 5000ms | < 10000ms | Heavy generation operation |
| AI analysis proxy | < 3000ms | < 8000ms | < 15000ms | LLM-bound operation |
| Search endpoint | < 300ms | < 800ms | < 1500ms | Full-text search |
| Analytics dashboard | < 500ms | < 1500ms | < 3000ms | Aggregation query |

---

## Throughput Targets (Production Load)

| Scenario | Concurrent VUs | Duration | Expected RPS | Pass Criteria |
|---|---|---|---|---|
| Auth load test | 50 | 120s | 40+ req/s | Error rate < 1%, p95 < 500ms |
| Mixed API read | 100 | 180s | 80+ req/s | Error rate < 2%, p95 < 1000ms |
| Document upload | 10 | 120s | 5+ uploads/s | No 5xx, all complete < 30s |
| Record save burst | 50 | 60s | 30+ req/s | Error rate < 1%, p95 < 800ms |

---

## Background Job Throughput

| Job Type | Target Throughput | Max Pending Queue Depth |
|---|---|---|
| Document analysis | 5 jobs/minute | 50 jobs |
| Knowledge Base update | 10 ops/minute | 100 ops |
| Email notification | 20 msgs/minute | 200 msgs |
| Backup (scheduled) | 1 job/day | 1 job |

---

## Frontend Rendering Targets (Lighthouse on `npm run build`)

| Metric | Target | Tool |
|---|---|---|
| First Contentful Paint (FCP) | < 1.8s | Lighthouse |
| Largest Contentful Paint (LCP) | < 2.5s | Lighthouse |
| Total Blocking Time (TBT) | < 200ms | Lighthouse |
| Cumulative Layout Shift (CLS) | < 0.1 | Lighthouse |
| Bundle size (gzipped JS) | < 400 KB | webpack-bundle-analyzer |
| Time to Interactive (TTI) | < 3.5s | Lighthouse |

**Current bundle (Phase 11 build):**

| Bundle | Size (gzip) |
|---|---|
| `main.js` | 137.48 KB ✅ |
| `547.chunk.js` | 258.3 KB ⚠️ (charts — acceptable) |
| `862.chunk.js` | 128.8 KB ✅ |
| `238.chunk.js` | 92.45 KB ✅ |
| `main.css` | 44.63 KB ✅ |

---

## Database Performance Targets

| Operation | Target Latency | Index Required |
|---|---|---|
| User lookup by userId | < 5ms | `userId_1` |
| Records by user + module | < 20ms | `userUUID_1_moduleName_1` |
| Audit log query by institute | < 50ms | `instituteId_1_action_1_createdAt_-1` |
| Knowledge record by standardKey | < 30ms | `instituteId_1_standardKey_1` |
| Queue jobs by status+priority | < 10ms | `status_1_priority_1_createdAt_1` |
| Analytics snapshot retrieval | < 100ms | `instituteId_1_type_1_computedAt_-1` |

---

## How to Run Performance Tests

### Prerequisites
```bash
# Install k6 (https://k6.io/docs/getting-started/installation/)
# Windows:
winget install k6 --source winget

# macOS:
brew install k6
```

### Running Tests
```bash
# Auth load test (requires TEST_USERNAME and TEST_PASSWORD env vars)
k6 run tests/performance/k6/auth.k6.js \
  --env BASE_URL=http://localhost:5000 \
  --env TEST_USERNAME=load_test_faculty \
  --env TEST_PASSWORD=LoadTest@2026!

# Mixed API load test (requires AUTH_TOKEN from a valid login)
k6 run tests/performance/k6/api.k6.js \
  --env BASE_URL=http://localhost:5000 \
  --env AUTH_TOKEN=$(curl -s -X POST http://localhost:5000/login \
    -H "Content-Type: application/json" \
    -d '{"username":"admin","password":"pass"}' | jq -r .accessToken)
```

### Interpreting Results
- **Green** → all thresholds met → deployment approved
- **Yellow** → p95 within 20% of threshold → monitor closely
- **Red** → threshold exceeded → investigate before deploying

---

## Scaling Guidelines

| Institutional Size | Concurrent Users | Recommended Setup |
|---|---|---|
| Small college (< 500 users) | 10–30 | Single Render instance (512 MB) |
| Mid-size university (500–2000) | 30–100 | Single Render instance (1 GB) + Atlas M10 |
| Large university (2000–10000) | 100–500 | 2× Render instances + Atlas M30 + Redis cache |
| Multi-campus system (10000+) | 500+ | Container cluster + Atlas Dedicated + Redis Cluster |
