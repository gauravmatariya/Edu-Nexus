# EduNexus — Enterprise Acceptance Scenarios

> **Purpose:** Define and verify acceptance criteria for enterprise production readiness  
> **Audience:** QA engineers, platform administrators, accreditation reviewers  
> **Phase:** 11 — Enterprise Transformation

---

## Test Scenario Structure

Each scenario follows the format:

```
ID: EAS-XXX
Title: Human-readable name
Category: Auth / API / Governance / Monitoring / Onboarding / Security / AI
Preconditions: State required before test
Steps: Numbered actions
Expected Result: Observable outcome
Acceptance Criteria: Pass/fail definition
```

---

## Category 1: Authentication & Authorization

### EAS-001: Multi-role login and session management

**Preconditions:** Users exist for each role (super_admin, university_admin, faculty, student)

**Steps:**
1. Log in as `super_admin` → verify JWT issued with 15-minute TTL
2. Access `GET /api/governance/changes` → expect 200 (admin can see)
3. Log in as `student` → attempt `GET /api/governance/changes` → expect 403
4. Wait 16 minutes (or manipulate token expiry) → access any `/api/*` → expect 401
5. Use refresh token → expect new access token issued

**Expected Result:** RBAC enforced at every level; token expiry forces re-auth

**Acceptance Criteria:** ✅ All 5 steps produce expected HTTP codes

---

### EAS-002: Brute-force protection

**Preconditions:** Auth rate limiter active (20/min zone)

**Steps:**
1. Send 21 login requests within 1 minute
2. Observe response to 21st request

**Expected Result:** HTTP 429 "Too Many Requests"

**Acceptance Criteria:** ✅ 429 returned before 21st attempt succeeds

---

### EAS-003: JWT tampering rejection

**Steps:**
1. Obtain valid access token
2. Modify token payload (change role to `super_admin`) without re-signing
3. Send modified token to `GET /api/governance/changes`

**Expected Result:** HTTP 401 with `"Invalid token"` message

**Acceptance Criteria:** ✅ Modified tokens always rejected

---

## Category 2: Operational API Correctness

### EAS-010: Change request full lifecycle

**Preconditions:** Authenticated as `university_admin`

**Steps:**
1. `POST /api/governance/changes` with `type="schema_migration"`, `impact="high"`, no rollbackPlan
2. Expect 400 (high impact requires rollback plan)
3. Repeat with `rollbackPlan` filled → expect 201
4. `POST /api/governance/changes/:id/submit` → expect status `pending_review`
5. Authenticate as `super_admin`, `POST /api/governance/changes/:id/approve`
6. Verify `GET /api/governance/changes/:id` shows `status: "approved"`
7. Verify AuditLog entry created for step 5

**Acceptance Criteria:** ✅ Validation enforced, workflow transitions correct, audit entry present

---

### EAS-011: Feature flag targeting

**Preconditions:** Feature flag `pilot_feature` created with `enabled=false`, `enabledForInstitutions=["iit-bombay"]`

**Steps:**
1. Authenticate as user from institution `iit-bombay`
2. `GET /api/features/pilot_feature` → expect `enabled: true`
3. Authenticate as user from institution `iit-delhi`
4. `GET /api/features/pilot_feature` → expect `enabled: false`
5. Access route guarded by `requireFeature("pilot_feature")` with iit-delhi user
6. Expect HTTP 403

**Acceptance Criteria:** ✅ Institution-targeted flags evaluated correctly; gate blocks access

---

### EAS-012: Health dashboard completeness

**Preconditions:** All services running

**Steps:**
1. `GET /api/health/dashboard` as admin
2. Verify response contains: `status`, `database`, `aiBackend`, `queue`, `storage`, `process`, `anomalyDetector`, `metrics`
3. Stop AI backend service
4. Re-call `GET /api/health/dashboard`
5. Verify `status: "degraded"`, `aiBackend.status: "unreachable"`
6. Verify `/health` still returns 200 (degraded ≠ down)

**Acceptance Criteria:** ✅ Dashboard reflects real-time state; degraded correctly distinguished from unhealthy

---

### EAS-013: Maintenance recommendations lifecycle

**Steps:**
1. `POST /api/maintenance/run` (as super_admin) → expect 200 "analysis started"
2. Wait 5 seconds, `GET /api/maintenance/recommendations`
3. Verify response contains `summary` object with severity counts
4. Pick an active recommendation, `PATCH /api/maintenance/recommendations/:id/resolve`
5. Verify `resolvedAt` populated, record no longer in default active list
6. `GET /api/maintenance/history` → verify resolved record appears

**Acceptance Criteria:** ✅ Full lifecycle (detect → resolve → history) works correctly

---

## Category 3: Institutional Onboarding

### EAS-020: Institution creation to activation

**Steps:**
1. `POST /api/onboarding/institutions` with `institutionId="test-university"`, `displayName="Test University"`
2. Verify status `in_progress`
3. `PATCH /api/onboarding/institutions/test-university` with departments array (3 items)
4. `POST /api/onboarding/institutions/test-university/validate` → verify `valid: true`
5. `GET /api/onboarding/checklist/test-university` → verify progress > 50%
6. `POST /api/onboarding/institutions/test-university/activate`
7. Verify `onboardingStatus: "active"` and `activatedAt` populated
8. Verify audit log entry for activation

**Acceptance Criteria:** ✅ Full 6-step onboarding journey completes without errors

---

### EAS-021: Accreditation frameworks catalog

**Steps:**
1. `GET /api/onboarding/frameworks` → expect 200 with array of frameworks
2. Verify at least 10 frameworks in response
3. `GET /api/onboarding/frameworks?region=India` → verify only Indian frameworks returned

**Acceptance Criteria:** ✅ Catalog serves 10+ frameworks; region filter works

---

## Category 4: Background Services

### EAS-030: Anomaly detector evaluation

**Preconditions:** Anomaly detector running (enabled by default)

**Steps:**
1. `GET /api/health/dashboard` → check `anomalyDetector.enabled: true`
2. Simulate 50 errors: send 50 requests to an endpoint that throws
3. Wait 60 seconds for anomaly evaluation cycle
4. Verify admin notification created with type `anomaly_alert` in `Notification` collection

**Acceptance Criteria:** ✅ Error rate anomaly detected and notification dispatched within 90 seconds

---

### EAS-031: Backup scheduler and recovery

**Steps:**
1. `POST /api/backup` → trigger manual backup
2. `GET /api/backup` → verify latest backup entry shows `status: "completed"`
3. Create test knowledge record
4. Note record ID
5. `POST /api/backup/:backupId/restore` (using backup taken BEFORE step 3 creation)
6. Verify test record from step 3 no longer exists

**Acceptance Criteria:** ✅ Manual backup completes; restore removes data created after backup

---

## Category 5: Security Controls

### EAS-040: Secret scanning (pre-merge)

**Steps:**
1. Create branch, add a file containing a fake API key pattern
2. Push to GitHub, trigger CI
3. Verify `secret-scan` GitHub Actions job fails
4. Remove the pattern, push again
5. Verify CI passes

**Acceptance Criteria:** ✅ Gitleaks detects secrets and blocks CI

---

### EAS-041: CORS enforcement

**Steps:**
1. Send request to `/api/users/me` with `Origin: https://malicious-site.com`
2. Verify response has no `Access-Control-Allow-Origin` header (or it doesn't match)
3. Send request with `Origin: <configured FRONTEND_URL>`
4. Verify CORS header present

**Acceptance Criteria:** ✅ Only allowlisted origins receive CORS headers

---

### EAS-042: Rate limiting per zone

**Steps:**
1. Send 101 requests to `/api/records` within 1 minute
2. Verify request 101 returns HTTP 429
3. Send 21 requests to `/login` within 1 minute
4. Verify request 21 returns HTTP 429

**Acceptance Criteria:** ✅ Both rate limit zones enforced independently

---

### EAS-043: File upload type validation

**Steps:**
1. Attempt to upload a `.exe` file to `/api/imported-files`
2. Verify HTTP 400 rejection
3. Upload a valid `.pdf` → verify 200 success

**Acceptance Criteria:** ✅ Disallowed file types rejected; allowed types accepted

---

## Category 6: Deployment Pipeline

### EAS-050: CI quality gate

**Steps:**
1. Introduce a failing Jest test
2. Push to `main`
3. Observe GitHub Actions `ci.yml` fail at test step
4. Fix the test, push again
5. Verify CI passes

**Acceptance Criteria:** ✅ Failing tests block the pipeline; fixes unblock it

---

### EAS-051: Release checklist pre-deployment validation

**Steps:**
1. Remove `JWT_SECRET` from backend `.env`
2. Run `node backend/scripts/release-checklist.js`
3. Verify exit code 1 with clear failure message
4. Restore `JWT_SECRET`
5. Run checklist again → verify exit code 0

**Acceptance Criteria:** ✅ Missing required env var blocks release with informative message

---

## Acceptance Sign-off

| Scenario Group | Count | Status |
|---|---|---|
| Authentication & Authorization | 3 | ⬜ Pending |
| Operational API Correctness | 4 | ⬜ Pending |
| Institutional Onboarding | 2 | ⬜ Pending |
| Background Services | 2 | ⬜ Pending |
| Security Controls | 4 | ⬜ Pending |
| Deployment Pipeline | 2 | ⬜ Pending |
| **Total** | **17** | |

**Release Gate:** All 17 scenarios must show ✅ before production certification.

---

*This document must be completed and signed off by the Platform Lead and Security Lead before PRODUCTION_CERTIFICATION.md is issued.*
