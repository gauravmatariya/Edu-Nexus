# EduNexus Production Security Checklist

> **Phase:** 11 — Enterprise Transformation  
> **Version:** 1.0  
> **Last Updated:** Phase 11 completion  
> **Status:** Must be completed and signed before production certification

---

## Instructions

Work through each section. Mark items:
- ✅ **PASS** — Control verified and functioning
- ❌ **FAIL** — Control missing or broken (block release)
- ⚠️ **PARTIAL** — Control present but needs improvement (note-worthy)
- ⬜ **NOT TESTED** — Untested in this cycle

---

## Section 1: Authentication & Session Management

| # | Control | Verification Method | Status |
|---|---|---|---|
| 1.1 | JWT access tokens expire in ≤ 15 minutes | Decode token, check `exp` field | ⬜ |
| 1.2 | Refresh tokens are httpOnly cookies | Inspect Set-Cookie header | ⬜ |
| 1.3 | JWT secret is ≥ 32 characters and not a default value | Run `node scripts/release-checklist.js` | ⬜ |
| 1.4 | Expired tokens are rejected with HTTP 401 | Send expired token, expect 401 | ⬜ |
| 1.5 | Tampered tokens are rejected with HTTP 401 | Modify payload, expect 401 | ⬜ |
| 1.6 | Logout invalidates the session (refresh token revocation) | Logout then use old refresh token | ⬜ |
| 1.7 | Google OAuth redirect URI is validated | Attempt OAuth with invalid redirect | ⬜ |
| 1.8 | Account lockout after failed attempts | Attempt >5 consecutive failures | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 2: Authorization (RBAC)

| # | Control | Verification Method | Status |
|---|---|---|---|
| 2.1 | Student cannot access admin routes | Send student JWT to `/api/governance/*` | ⬜ |
| 2.2 | Faculty cannot access other institution's data | Cross-institute request returns 403 | ⬜ |
| 2.3 | Institute admin cannot elevate own role | Attempt `PATCH /api/users/:id` with role=super_admin | ⬜ |
| 2.4 | RBAC enforced consistently on all 26 route modules | Spot-check 5 routes with wrong role | ⬜ |
| 2.5 | Feature flags enforce access independently from RBAC | Test `requireFeature` middleware | ⬜ |
| 2.6 | Resource ownership verified (user can only edit own records) | Attempt to modify another user's record | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 3: Input Validation & Injection Prevention

| # | Control | Verification Method | Status |
|---|---|---|---|
| 3.1 | MongoDB injection prevented (NoSQL injection) | Send `{"$gt": ""}` as query param | ⬜ |
| 3.2 | XSS prevention via response headers | Check `X-XSS-Protection` header present | ⬜ |
| 3.3 | File upload type validation (no .exe, .sh, .js) | Upload executable file → expect 400 | ⬜ |
| 3.4 | File size limit enforced (default 20MB) | Upload 25MB file → expect 413 | ⬜ |
| 3.5 | Joi validation on all mutation endpoints | Send invalid body schema → expect 400 | ⬜ |
| 3.6 | Path traversal prevention in file operations | Try `../../../etc/passwd` in filename | ⬜ |
| 3.7 | Rate limiting blocks abusive requests | Send >100 API requests in 1 minute | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 4: Transport Security

| # | Control | Verification Method | Status |
|---|---|---|---|
| 4.1 | HTTPS enforced (HTTP redirects to HTTPS) | `curl http://your-domain.com` → 301 redirect | ⬜ |
| 4.2 | HSTS header present | Check `Strict-Transport-Security` in response | ⬜ |
| 4.3 | TLS 1.2+ only (TLS 1.0/1.1 disabled) | Run: `nmap --script ssl-enum-ciphers` | ⬜ |
| 4.4 | CORS restricted to known origins | Send request from unknown origin, check CORS headers | ⬜ |
| 4.5 | X-Frame-Options prevents clickjacking | Check `X-Frame-Options: SAMEORIGIN` header | ⬜ |
| 4.6 | Content-Security-Policy header present | Check `Content-Security-Policy` header | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 5: Secret & Credential Management

| # | Control | Verification Method | Status |
|---|---|---|---|
| 5.1 | No secrets in git history | Run `git log --all --full-history | gitleaks detect --pipe` | ⬜ |
| 5.2 | Environment variables not logged | Review logs — no JWT_SECRET, DB URIs visible | ⬜ |
| 5.3 | API keys not present in frontend JavaScript bundle | Inspect browser bundle for `sk-`, `Bearer `, etc. | ⬜ |
| 5.4 | MongoDB connection string not exposed in error responses | Trigger DB error, inspect response body | ⬜ |
| 5.5 | Error messages don't leak stack traces in production | Set NODE_ENV=production, trigger error, check response | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 6: Dependency Security

| # | Control | Verification Method | Status |
|---|---|---|---|
| 6.1 | No critical NPM vulnerabilities | `npm audit --audit-level=critical` in /backend | ⬜ |
| 6.2 | No critical NPM vulnerabilities (frontend) | `npm audit --audit-level=critical` in /frontend | ⬜ |
| 6.3 | No critical Python vulnerabilities | `safety check` in /ai_backend | ⬜ |
| 6.4 | CodeQL analysis passes | Check GitHub Actions security-scan.yml results | ⬜ |
| 6.5 | Trivy container scan passes | Check Trivy SARIF report in GitHub Security tab | ⬜ |
| 6.6 | All dependencies pinned (no wildcard `*` versions) | Review `package.json` and `requirements.txt` | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 7: Audit & Logging

| # | Control | Verification Method | Status |
|---|---|---|---|
| 7.1 | AuditLog records sensitive operations | Verify logs: login, data export, role change | ⬜ |
| 7.2 | AuditLog entries are immutable | Attempt `DELETE /api/audit` → expect 405/403 | ⬜ |
| 7.3 | Logs include traceId for correlation | Verify `X-Trace-Id` header in responses | ⬜ |
| 7.4 | Logs do not contain sensitive data (passwords, tokens) | Review 100 log lines for sensitive data | ⬜ |
| 7.5 | Failed authentication attempts logged | Attempt invalid login, verify audit entry | ⬜ |
| 7.6 | Administrative actions logged (governance changes) | Approve/reject change request, verify audit | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 8: Governance & Change Management

| # | Control | Verification Method | Status |
|---|---|---|---|
| 8.1 | High/critical changes require rollback plan | POST change with high impact, no rollback → 400 | ⬜ |
| 8.2 | Only super_admin can approve change requests | Faculty attempts approval → 403 | ⬜ |
| 8.3 | Deployment records are written for each deploy | Check DeploymentRecord collection after deploy | ⬜ |
| 8.4 | Feature flags cannot be enabled without authentication | Access flag endpoint without token → 401 | ⬜ |

**Section Notes:** _______________________________________________

---

## Section 9: Operational Resilience

| # | Control | Verification Method | Status |
|---|---|---|---|
| 9.1 | Service recovers from AI backend failure | Stop AI backend; verify platform continues | ⬜ |
| 9.2 | Circuit breaker prevents cascade failures | Force AI backend errors; verify breaker opens | ⬜ |
| 9.3 | Graceful shutdown drains connections | Send SIGTERM; verify in-flight requests complete | ⬜ |
| 9.4 | `/health` returns 200 even during DB reconnection | Briefly drop DB, check health endpoint | ⬜ |
| 9.5 | Backup recovery verified (RPO < 24h, RTO < 2h) | Execute full backup restore scenario | ⬜ |

**Section Notes:** _______________________________________________

---

## Sign-off Requirements

All items must be either ✅ PASS or documented exceptions before production certification is granted.

| Role | Name | Signature | Date |
|---|---|---|---|
| Platform Lead | | | |
| Security Lead | | | |
| QA Lead | | | |
| CTO / Engineering Director | | | |

---

**Total Controls:** 52  
**Required Pass Rate:** 100% of ❌ items resolved  
**Partial items:** Must have documented remediation plan

---

*This checklist was generated as part of EduNexus Phase 11 Enterprise Transformation.*  
*Complete before issuing `PRODUCTION_CERTIFICATION.md`.*
