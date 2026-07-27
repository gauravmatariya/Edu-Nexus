# EduNexus — Operations Runbook

> **Version:** Phase 11  
> **Audience:** Platform administrators, on-call engineers  
> **Purpose:** Step-by-step procedures for diagnosing and resolving operational incidents

---

## Table of Contents

1. [Service Topology](#service-topology)
2. [Health Check Reference](#health-check-reference)
3. [Incident Triage Procedures](#incident-triage-procedures)
4. [Common Incident Playbooks](#common-incident-playbooks)
5. [Log Analysis Guide](#log-analysis-guide)
6. [Backup & Recovery](#backup--recovery)
7. [Monitoring & Alerts](#monitoring--alerts)
8. [Escalation Matrix](#escalation-matrix)

---

## Service Topology

```
Internet → Nginx (port 80/443)
           ├── → Backend API (Node.js, port 5000)
           │        ├── MongoDB (mongoose)
           │        ├── AI Backend (HTTP, port 8000)
           │        ├── Google Drive (OAuth API)
           │        ├── Background Services:
           │        │     - Queue Worker (processing jobs)
           │        │     - Background Insights (5-min scans)
           │        │     - Backup Scheduler (cron)
           │        │     - Anomaly Detector (60s evaluation)
           │        │     - Maintenance Analyzer (6h cron)
           │        └── Circuit Breakers: ai-backend, drive
           └── → AI Backend (Python/FastAPI, port 8000)
                    ├── MongoDB (motor async)
                    ├── ChromaDB (vector store)
                    ├── OCR Pipeline (Tesseract + OpenCV)
                    └── OpenRouter AI (HTTP)
```

---

## Health Check Reference

| Endpoint | Auth | Purpose | Healthy Response |
|---|---|---|---|
| `GET /health` | None | Liveness — process alive | `{"status":"ok"}` |
| `GET /ready` | None | Readiness — DB connected | `{"status":"ready","db":"connected"}` |
| `GET /ping` | None | Keep-alive | `pong` |
| `GET /api/health/dashboard` | Admin JWT | Full system snapshot | `{"status":"healthy","summary":{...}}` |
| `GET /api/health/services` | Admin JWT | Individual service status | `{"data":[...]}` |
| `GET /api/metrics` | Admin JWT | Operational metrics | `{"metrics":{...}}` |

**Status levels:**
- `healthy` — All systems nominal
- `degraded` — DB connected but AI backend unreachable (workflows continue, AI features disabled)
- `unhealthy` — Database disconnected (all API requests return 503)

---

## Incident Triage Procedures

### Step 1: Determine Severity

| Severity | Criteria | Response Time |
|---|---|---|
| P1 - Critical | Platform completely down, data loss risk | Immediate |
| P2 - High | Major feature unavailable (AI, exports, auth) | < 30 minutes |
| P3 - Medium | Degraded performance, non-critical feature failure | < 4 hours |
| P4 - Low | Cosmetic issues, minor UX problems | Next business day |

### Step 2: Initial Assessment (< 5 minutes)

```bash
# Check all endpoints immediately
curl https://your-backend.onrender.com/health
curl https://your-backend.onrender.com/ready
curl https://your-backend.onrender.com/ping

# Full health dashboard (requires admin token)
curl -H "Authorization: Bearer <admin-token>" \
     https://your-backend.onrender.com/api/health/dashboard | python3 -m json.tool
```

### Step 3: Check recent logs

Look for patterns in the last 5-10 minutes of logs:
- `ERROR` level entries
- `Circuit breaker` state changes
- `DB init error` messages
- `Anomaly detected` warnings

---

## Common Incident Playbooks

### PB-01: Backend Completely Down (HTTP 5xx or no response)

**Symptoms:** `/health` returns non-200, or connection refused

**Triage:**
1. Check if process is running: verify in Render/Railway dashboard
2. Check startup logs for DB connection errors
3. Verify MongoDB URI is valid and cluster is reachable
4. Check environment variables are all set (see `/api/health/dashboard`)

**Resolution:**
1. If DB connection failing: verify `MONGODB_URI` env var, check MongoDB Atlas cluster status
2. If startup crash: check logs for missing env vars or syntax errors
3. If memory limit exceeded: increase container memory allocation
4. If port conflict: verify PORT env var matches platform configuration

**Rollback if needed:**
- Trigger previous stable deployment via GitHub Actions → deploy-production.yml

---

### PB-02: Database Not Connecting (`/ready` returns 503)

**Symptoms:** `/health` returns 200, `/ready` returns 503, all `/api/*` return 503

**Triage:**
1. `GET /ready` → check `"reason"` field
2. Check MongoDB Atlas cluster state (paused, network error?)
3. Verify `MONGODB_URI` has correct credentials and cluster address

**Resolution:**
1. **Atlas cluster paused:** Resume from Atlas dashboard
2. **Network error:** Check IP allowlist in Atlas → Network Access → Add current IP
3. **Auth error:** Regenerate database user password, update `MONGODB_URI`
4. **Connection pool exhausted:** Reduce `MAX_CONCURRENT_JOBS`, restart service

---

### PB-03: AI Backend Unreachable (Circuit Breaker Open)

**Symptoms:** AI-related features return errors, `/api/health/dashboard` shows AI backend `unreachable`

**Triage:**
1. `GET /api/health/services` → check `aiBackend.status`
2. Check AI backend service logs (Render/Railway)
3. Verify `PYTHON_AI_URL` env var is correct
4. Check if AI backend is starting up (cold start can take 60s)

**Resolution:**
1. If AI service is down: restart in deployment platform
2. If cold-start delay: wait 90s, circuit breaker will re-probe automatically
3. If OOM: increase AI backend container memory (it needs 512MB+ for OCR)
4. **User impact:** Platform continues operating normally; AI features (document analysis, module generation, copilot) are unavailable until AI backend recovers

---

### PB-04: Processing Queue Stuck

**Symptoms:** Jobs stay in `processing` status for > 1 hour. Users report document analysis never completing.

**Triage:**
```bash
# Check queue depth
curl -H "Authorization: Bearer <admin-token>" \
     https://your-backend.onrender.com/api/queue

# Check for stuck jobs
curl -H "Authorization: Bearer <admin-token>" \
     "https://your-backend.onrender.com/api/queue?status=processing"
```

**Resolution:**
1. Identify stuck job IDs from `/api/queue?status=processing`
2. Reset stuck jobs: `PATCH /api/queue/:jobId` with `{"status": "pending"}`
3. Restart queue worker: restart backend service (worker auto-restarts)
4. If AI backend is the bottleneck: check AI backend health first (PB-03)

---

### PB-05: High Error Rate Anomaly Alert

**Symptoms:** Admin receives anomaly notification: "Error rate is X% in last 5 minutes"

**Triage:**
1. Check `/api/health/dashboard` → `metrics.errors_total`
2. Search logs for the error pattern: `"status":5xx`
3. Check if correlated with a specific endpoint or user action

**Resolution:**
1. If caused by a specific endpoint: check that route's handler for recent changes
2. If DB query errors: check MongoDB Atlas metrics for slow queries
3. If auth errors: check JWT secret hasn't changed
4. If deployment-related: consider rollback via deploy-production.yml

---

### PB-06: Storage Approaching Capacity

**Symptoms:** Maintenance recommendation "Upload storage critically full" or storage > 90%

**Immediate Actions:**
1. Check storage: `GET /api/health/dashboard` → `storage.usagePct`
2. Identify large files in uploads directory
3. Archive old uploads to Google Drive if Drive integration is configured
4. Delete orphaned uploads (files without corresponding DB records)

**Prevention:**
- Configure Google Drive integration to store files externally
- Set `STORAGE_LIMIT_MB` env var to match your actual disk allocation
- Review document retention policies per institution

---

### PB-07: Backup Failure

**Symptoms:** Maintenance recommendation "No recent backup found" or backup errors in logs

**Triage:**
1. `GET /api/backup` → check last backup timestamp
2. Check backup service logs for error details
3. Verify `BACKUP_CRON_SCHEDULE` env var is set

**Resolution:**
1. Trigger manual backup: `POST /api/backup` (admin auth required)
2. Verify backup completed: `GET /api/backup` → check latest entry
3. If scheduled backup failing: check cron expression syntax in env vars
4. Verify backups directory exists and has write permissions

---

## Log Analysis Guide

### Log structure (Winston JSON format)

Every log entry has these fields:

```json
{
  "timestamp": "2026-07-27T11:00:00.000Z",
  "level": "info|warn|error|debug",
  "message": "Human-readable description",
  "traceId": "uuid-v4",
  "userId": "user-id or 'anonymous'",
  "role": "admin|faculty|...",
  "method": "GET|POST|...",
  "path": "/api/endpoint",
  "status": 200,
  "durationMs": 45,
  "ip": "1.2.3.4"
}
```

### Useful log search patterns

```bash
# Find all errors in last hour
grep '"level":"error"' logs/combined.log | tail -50

# Find requests for a specific trace ID (follow a user's session)
grep "\"traceId\":\"abc-123\"" logs/combined.log

# Find slow requests (> 2000ms)
grep "SLOW_REQUEST" logs/combined.log

# Find DB errors
grep "mongoose\|MongoDB\|db error" logs/combined.log

# Find anomaly detections
grep "Anomaly detected" logs/combined.log

# Find circuit breaker state changes
grep "circuit.breaker\|OPEN\|CLOSED" logs/combined.log
```

---

## Backup & Recovery

### Backup schedule
- **Default:** Daily at 02:00 (configurable via `BACKUP_CRON_SCHEDULE`)
- **Retention:** 30 days (configurable via `BACKUP_RETENTION_DAYS`)
- **Format:** JSON export of all MongoDB collections

### Manual backup
```bash
POST /api/backup
Authorization: Bearer <admin-token>
```

### Restore procedure

> [!CAUTION]
> Restoring from backup overwrites the current database. Always verify the backup before proceeding.

1. Identify target backup: `GET /api/backup` → find backup ID
2. Verify backup file integrity: check file size > 0 and JSON is valid
3. Stop the backend service temporarily
4. Restore: `POST /api/backup/:backupId/restore` (super_admin only)
5. Restart backend service
6. Verify: `GET /ready` → confirms DB connected
7. Spot-check data: verify recent records are present

### Complete disaster recovery

See [DISASTER_RECOVERY.md](./DISASTER_RECOVERY.md) for full RTO/RPO procedures.

---

## Monitoring & Alerts

### Anomaly detector thresholds

| Anomaly Type | Default Threshold | Env Variable |
|---|---|---|
| Latency spike | 3 sigma above baseline | `ANOMALY_LATENCY_SIGMA_THRESHOLD` |
| Error rate | > 5% of requests | `ANOMALY_ERROR_RATE_THRESHOLD` |
| Queue depth | 2× normal depth | `ANOMALY_QUEUE_DEPTH_MULTIPLIER` |
| AI latency | 1.5× baseline | `ANOMALY_AI_LATENCY_MULTIPLIER` |
| Cooldown | 5 minutes between alerts | `ANOMALY_COOLDOWN_MS` |

### Maintenance analyzer schedule
- Runs: every 6 hours (triggered by background service)
- Manual trigger: `POST /api/maintenance/run` (super_admin)
- Results: `GET /api/maintenance/recommendations`

---

## Escalation Matrix

| Issue | First Responder | Escalate To | Escalation Trigger |
|---|---|---|---|
| Service down | Platform admin | Engineering lead | > 15 min unresolved |
| Data loss risk | Engineering lead | CTO | Immediately |
| Security breach | Engineering lead | CISO + CTO | Immediately |
| Performance degradation | Platform admin | Engineering lead | > 2h unresolved |
| Backup failure | Platform admin | Engineering lead | 2nd consecutive failure |

---

*Last updated: Phase 11 — EduNexus Enterprise Production Maturity*  
*For architecture context, see [ENTERPRISE_ARCHITECTURE.md](./ENTERPRISE_ARCHITECTURE.md)*
