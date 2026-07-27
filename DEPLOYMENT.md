# EduNexus — Production Deployment Runbook

## Pre-Deployment Checklist

Run these checks before deploying any release to production:

```bash
# 1. Validate environment configuration and DB/AI connectivity
npm run validate

# 2. Verify all critical database indexes are present
npm run validate-indexes

# 3. Run pending database migrations (idempotent — safe to re-run)
npm run migrate

# 4. Verify Node.js syntax for all new files
node --check server.js
```

### Required Environment Variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB Atlas connection string |
| `JWT_SECRET` | ✅ | Min 20 chars — **change from default in production** |
| `JWT_REFRESH_SECRET` | ✅ | Min 20 chars — separate from JWT_SECRET |
| `PYTHON_AI_URL` | ✅ | FastAPI AI backend base URL |
| `FRONTEND_URL` | ✅ | Deployed Vercel frontend URL |
| `ALLOWED_ORIGINS` | ✅ | Comma-separated CORS origins |
| `BACKUP_ENCRYPTION_KEY` | Recommended | Enables AES-256 backup encryption |
| `GOOGLE_CLIENT_ID` | Optional | For Google Drive integration |
| `BACKUP_RETENTION_DAYS` | Optional | Default: 30 |
| `MAX_CONCURRENT_JOBS` | Optional | Default: 3 |

---

## Deployment Procedure (Render / Cloud)

1. **Deploy new code** to Render/Cloud service
2. Render sets env vars automatically from dashboard
3. Server starts — `/health` returns 200 immediately
4. DB connection attempt begins in background
5. `/ready` returns 503 until DB is connected (~ 5-15s)
6. `_dbReady` gate opens — `/api/*` begins accepting requests
7. Background services start (queue worker, backup scheduler)

### Health Verification (Post-Deploy)

```bash
# Check liveness
curl https://your-backend.onrender.com/health

# Check readiness (should be 200 within 30s of deploy)
curl https://your-backend.onrender.com/ready

# Check operational metrics (requires admin token)
curl -H "Authorization: Bearer <admin_token>" \
     https://your-backend.onrender.com/api/metrics
```

---

## Rollback Procedure

### Immediate Rollback (Render)
1. Go to Render Dashboard → Service → Deploys
2. Click the last stable deploy → "Rollback"
3. Verify `/ready` returns 200 after rollback

### Database Rollback
Migrations are **non-destructive** (additive only):
- `001_add_user_sessions` — adds empty arrays, never removes data
- `002_add_job_priority` — adds default values, never removes data

To roll back a migration manually:
```javascript
// Connect to MongoDB and run:
db.users.updateMany({}, { $unset: { sessions: "", failedLoginAttempts: "", lockedUntil: "", permissions: "" } })
db.processingjobs.updateMany({}, { $unset: { priority: "", workerNode: "", dependsOn: "" } })
```

---

## Backup & Recovery

### Manual Backup
```bash
POST /api/backup/create
Authorization: Bearer <admin_token>
```

### Verify Backup Integrity
```bash
GET /api/backup/verify/:filename
Authorization: Bearer <admin_token>
```

### Restore from Backup (Dry Run)
```bash
POST /api/backup/restore
{ "filename": "backup_UVPCE_2026-...json", "dryRun": true }
```

### Restore from Backup (Commit)
```bash
POST /api/backup/restore
{ "filename": "backup_UVPCE_2026-...json", "dryRun": false }
```

### Automated Backup Schedule
Backups run automatically at **02:00 UTC daily** (configurable via `BACKUP_CRON_SCHEDULE`).
Backups older than `BACKUP_RETENTION_DAYS` (default: 30) are auto-deleted.

---

## Incident Response

### AI Backend Down
- Circuit breaker opens after 5 consecutive failures
- All AI routes return `503 Service Temporarily Unavailable` + `Retry-After` header
- Non-critical AI features (insights, forecasts) return cached data
- Frontend shows `ServiceStatusBanner` automatically
- Circuit breaker enters HALF_OPEN after 30s and tests with one probe request
- Check `/api/metrics` for `circuit_breakers.ai-backend.state`

### Database Disconnected
- `/ready` returns 503
- Load balancer should redirect traffic to healthy replica
- Server reconnects automatically via Mongoose reconnect event
- Background jobs pause until DB reconnects

### Account Lockout (User Locked Out)
```bash
# Admin can unlock via Users API:
PATCH /api/users/:userId
{ "failedLoginAttempts": 0, "lockedUntil": null }
```

### Token Revocation (Compromised Session)
```bash
# User can revoke own sessions:
DELETE /api/auth/sessions/:sessionId
Authorization: Bearer <token>

# Admin can delete user's sessions by resetting sessions array:
PATCH /api/users/:userId
{ "sessions": [] }
```

---

## Performance Monitoring

### Slow Request Alerts
Requests taking longer than `SLOW_REQUEST_MS` (default: 2000ms) are automatically
logged at WARN level with `alert: "slow_request"` tag.

Check logs:
```bash
grep "slow_request" logs/combined-YYYY-MM-DD.log
```

### Slow Query Alerts
MongoDB queries taking longer than `SLOW_QUERY_MS` (default: 500ms) are logged at WARN level.

```bash
grep "slow_query" logs/combined-YYYY-MM-DD.log
```

### Metrics Dashboard
```bash
GET /api/metrics
Authorization: Bearer <admin_token>
```

Returns: request rates, latency percentiles (p50/p95/p99), error rates, queue depth,
memory usage, circuit breaker states.

---

## Log Files

| File | Contains |
|---|---|
| `logs/combined-YYYY-MM-DD.log` | All log levels — primary operational log |
| `logs/error-YYYY-MM-DD.log` | Errors only — quick incident triage |
| `logs/exceptions-YYYY-MM-DD.log` | Unhandled exceptions |
| `logs/rejections-YYYY-MM-DD.log` | Unhandled promise rejections |

Logs rotate daily. Files older than 14 days are automatically deleted (max 100MB per file).

---

## Security

### Audit Log Verification (Tamper Detection)
Each audit log entry contains a SHA-256 chain hash linking it to the previous entry.
The chain can be verified programmatically to detect tampering.

### Session Security
- Access tokens expire in **15 minutes**
- Refresh tokens expire in **7 days**
- Max **5 concurrent sessions** per user
- Account locked for **15 minutes** after **5 failed attempts**
- Password history (last 5) enforced — prevents reuse

### Rate Limits
- Auth endpoints: **10 requests/minute/IP** (login, signup, refresh)
- API endpoints: **1000 requests/15 minutes/IP**
