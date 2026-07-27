# EduNexus — Enterprise Architecture

> **Version:** Phase 11  
> **Classification:** Internal Technical Reference  
> **Purpose:** Complete technical architecture documentation for enterprise deployments

---

## Executive Summary

EduNexus is a cloud-native, microservice-oriented academic intelligence platform designed for universities and accreditation bodies. It processes institutional documents, generates accreditation compliance modules, maintains a searchable Knowledge Base, and provides AI-powered advisory tools — all governed by an enterprise-grade RBAC system with full audit trails.

**Key metrics at Phase 11 maturity:**
- 26 API route modules across 7 functional domains
- 19 MongoDB models (14 operational + 5 governance)
- 5 background services with independent lifecycle management
- 4 AI capabilities (document intelligence, module generation, autofill, knowledge copilot)
- 10 accreditation frameworks supported out-of-the-box
- Zero-downtime deployments via staged rollouts with health gate

---

## System Architecture

### Component Diagram

```
╔══════════════════════════════════════════════════════════════════════════╗
║  INSTITUTIONAL USERS                                                     ║
║  Super Admin │ University Admin │ Institute Admin │ Faculty │ Student    ║
╠══════════════════════════════════════════════════════════════════════════╣
║  FRONTEND LAYER (React SPA, Vercel)                                      ║
║  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────┐  ║
║  │  Admin   │ │ Faculty  │ │ Student  │ │ AI Hub   │ │  Onboarding  │  ║
║  │Dashboard │ │Dashboard │ │Portal    │ │          │ │  Wizard      │  ║
║  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────────┘  ║
╠══════════════╦═══════════════════════════════════════════════════════════╣
║  NGINX       ║  SSL Termination, Rate Limiting, Upstream Routing         ║
╠══════════════╩═══════════════════════════════════════════════════════════╣
║  BACKEND API (Node.js/Express 5, Render)                                 ║
║                                                                          ║
║  ┌─────────────────────────────────────────────────────────────────┐     ║
║  │  Middleware Pipeline                                             │     ║
║  │  CORS → Body Parser → Tracing → Startup Gate → Security Headers │     ║
║  │  → Rate Limit → JWT Auth → RBAC → Observability → Route Handler │     ║
║  └─────────────────────────────────────────────────────────────────┘     ║
║                                                                          ║
║  FUNCTIONAL DOMAINS                                                      ║
║  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐     ║
║  │ Auth &   │ │Knowledge │ │Document  │ │Module    │ │Analytics │     ║
║  │ RBAC     │ │ Base     │ │Processing│ │Gen + AI  │ │+ Reports │     ║
║  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────┘     ║
║  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐     ║
║  │Governance│ │ Feature  │ │ Health   │ │Onboarding│ │ Backup & │     ║
║  │+ Changes │ │  Flags   │ │Dashboard │ │  Wizard  │ │ Recovery │     ║
║  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────┘     ║
║                                                                          ║
║  BACKGROUND SERVICES                                                     ║
║  Queue Worker │ Background Insights │ Backup Scheduler                   ║
║  Anomaly Detector │ Maintenance Analyzer                                 ║
╠══════════════════════════════════════════════════════════════════════════╣
║  AI BACKEND (Python/FastAPI, Render)                                     ║
║  Document Parser │ OCR Pipeline │ Module Generator │ Autofill            ║
║  Knowledge Copilot │ Gap Analysis │ NLP Processing                       ║
╠══════════════════════════════════════════════════════════════════════════╣
║  DATA LAYER                                                              ║
║  MongoDB Atlas (primary) │ ChromaDB (vectors) │ Google Drive (files)    ║
╚══════════════════════════════════════════════════════════════════════════╝
```

---

## Data Model Architecture

### Core Operational Models

| Model | Collection | Purpose |
|---|---|---|
| `User` | `users` | Multi-role authentication, OAuth, profile |
| `KnowledgeRecord` | `knowledgerecords` | Institutional Knowledge Base entries |
| `ImportedFile` | `importedfiles` | Google Drive → processed documents |
| `Module` | `modules` | Accreditation module templates |
| `AssignedModule` | `assignedmodules` | Per-institution module instances |
| `ProcessingJob` | `processingjobs` | Async document analysis queue |
| `AuditLog` | `auditlogs` | Immutable action audit trail |
| `BackgroundInsight` | `backgroundinsights` | Background intelligence findings |
| `FieldMapping` | `fieldmappings` | Knowledge schema field definitions |
| `Notification` | `notifications` | User/system notifications |

### Governance & Enterprise Models (Phase 11)

| Model | Collection | Purpose |
|---|---|---|
| `ChangeRequest` | `changerequests` | Formal change approval workflow |
| `DeploymentRecord` | `deploymentrecords` | Immutable deployment changelog |
| `MaintenanceRecommendation` | `maintenancerecommendations` | Proactive health advisories |
| `FeatureFlag` | `featureflags` | Per-institution feature toggles |
| `InstitutionConfig` | `institutionconfigs` | Per-institution configuration |

---

## Security Architecture

### Authentication Flow

```
Client → POST /api/auth/login → {email, password}
          ↓
      Hash verify (bcrypt)
          ↓
      Issue: Access Token (15m) + Refresh Token (7d, httpOnly cookie)
          ↓
Client → GET /api/* → Authorization: Bearer <access-token>
          ↓
      authenticateToken middleware → verify + decode JWT
          ↓
      authorizeRoles(…roles) middleware → check role permissions
          ↓
      rbac.middleware → granular permission check
          ↓
      Route Handler → Response
```

### Authorization Hierarchy

```
super_admin
  └── university_admin
        └── institute_admin
              └── admin
                    ├── faculty
                    └── student
```

### Security Layers

1. **Transport:** HTTPS enforced via Nginx + HSTS header
2. **Authentication:** JWT with short-lived access tokens + httpOnly refresh cookies
3. **Authorization:** Role-based + resource-based + institute-scoped checks
4. **Input Validation:** Joi validation on all mutation endpoints
5. **Rate Limiting:** Tiered limits (auth: 20/min, API: 100/min, upload: 10/min)
6. **Security Headers:** Helmet.js (CSP, X-Frame-Options, HSTS, etc.)
7. **Audit Logging:** Every sensitive operation recorded in `AuditLog` (immutable)
8. **Secret Scanning:** Gitleaks in CI/CD pipeline
9. **Dependency Scanning:** npm audit + Python safety weekly

---

## Background Services

All background services run as independent intervals within the main Node.js process with `unref()` to prevent blocking graceful shutdown.

| Service | Trigger | Purpose | Notes |
|---|---|---|---|
| Queue Worker | Continuous (poll) | Processes AI analysis jobs | Honors `MAX_CONCURRENT_JOBS` |
| Background Insights | Every 5 min | Duplicate detection, incomplete profiles, stale modules | Read-only, never mutates |
| Backup Scheduler | Cron (default: 02:00 daily) | MongoDB export + retention | Configurable via `BACKUP_CRON_SCHEDULE` |
| Anomaly Detector | Every 60s | Statistical anomaly evaluation | Sliding window analysis |
| Maintenance Analyzer | Every 6 hours | Health checks across all subsystems | Generates `MaintenanceRecommendation` docs |

---

## Feature Flag Architecture

Feature flags enable staged rollouts without code deployments.

### Evaluation priority (highest → lowest)

1. Flag expired → DISABLED
2. Environment not in `enabledInEnvironments` → DISABLED
3. User's institution in `enabledForInstitutions` → ENABLED
4. User's role in `enabledForRoles` → ENABLED
5. Global `enabled = true` → ENABLED
6. User within `rolloutPercentage` bucket (deterministic hash) → ENABLED
7. Default → DISABLED

### Implementation points
- **Backend:** `FeatureFlag` model, `/api/features` route, `featureGate.js` middleware
- **Frontend:** `useFeatureFlag()` hook with 5-minute client-side cache

---

## Operational Maturity (Phase 11)

### SRE Capabilities

| Capability | Implementation |
|---|---|
| Liveness probe | `GET /health` |
| Readiness probe | `GET /ready` (verifies DB connection) |
| Health dashboard | `GET /api/health/dashboard` |
| Anomaly detection | `anomalyDetector.js` service |
| Proactive maintenance | `maintenanceAnalyzer.js` service |
| Distributed tracing | `X-Trace-Id` header on every request |
| Structured logging | Winston JSON format with trace correlation |
| Metrics | In-memory counters exposed via `/api/metrics` |
| Circuit breakers | `utils/circuitBreaker.js` (AI backend, Drive API) |

### Deployment Pipeline

```
Push to main branch
    → CI quality gate (ci.yml)
         → npm test, jest --coverage, eslint
         → python pytest
    → Production deployment (deploy-production.yml)
         → Pre-deploy: release-checklist.js
         → GitHub Environment approval gate
         → Trigger Render hooks (backend + AI)
         → 60s health verification (3 retries)
         → Success or automatic rollback
         → Record in DeploymentRecord collection
```

### Change Management

All significant production changes go through `ChangeRequest` workflow:

```
Draft → Submit for Review → Approved → In Progress → Completed
                         ↘ Rejected
```

High/critical impact changes require:
- Rollback plan documented before submission
- At least one super_admin approval
- Linked deployment record upon execution

---

## Scalability Considerations

### Current constraints

- **Background services:** Single process — scale by increasing Render instance size
- **Queue worker:** `MAX_CONCURRENT_JOBS` env var controls parallelism
- **File storage:** Local uploads directory — migrate to S3/GCS for > 5GB
- **ChromaDB:** In-process vector store — migrate to hosted solution at 100k+ vectors

### Horizontal scaling path

1. Extract queue worker to separate process/service
2. Add Redis for distributed rate limiting and caching
3. Move uploads to S3-compatible storage
4. Migrate ChromaDB to Chroma Cloud or Pinecone
5. Add load balancer + multiple backend replicas

---

*This document reflects the Phase 11 production-ready architecture.*  
*For operational procedures, see [OPERATIONS_RUNBOOK.md](./OPERATIONS_RUNBOOK.md)*  
*For new developer setup, see [DEVELOPER_ONBOARDING.md](./DEVELOPER_ONBOARDING.md)*
