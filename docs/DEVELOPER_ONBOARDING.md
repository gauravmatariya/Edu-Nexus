# EduNexus — Developer Onboarding Guide

> **Version:** Phase 11  
> **Audience:** New developers joining the EduNexus platform team  
> **Time to first run:** ~30 minutes

---

## Architecture Overview

EduNexus is a three-tier academic intelligence platform:

```
┌─────────────────────────────────────────────────────────────┐
│  Frontend (React)          /frontend                        │
│  • Multi-role SPA (admin, faculty, student, AI)             │
│  • React Router, Context API, Custom hooks                  │
│  • Deployed on: Vercel                                       │
└─────────────────┬───────────────────────────────────────────┘
                  │ REST API (JSON)
┌─────────────────▼───────────────────────────────────────────┐
│  Backend API (Node.js / Express 5)    /backend              │
│  • 26 route modules, 19 Mongoose models                     │
│  • JWT auth, RBAC, audit logging                            │
│  • Background services: queue, insights, backup, anomaly    │
│  • Deployed on: Render                                       │
└──────────────┬──────────────────────────────────────────────┘
               │ HTTP (axios)
┌──────────────▼──────────────────────────────────────────────┐
│  AI Backend (Python / FastAPI)    /ai_backend               │
│  • Document parsing: PDF, DOCX, XLSX, images                │
│  • OCR pipeline: Tesseract + OpenCV                         │
│  • Module generation, autofill, copilot advisory            │
│  • ChromaDB vector store for Knowledge Base                 │
│  • Deployed on: Render (separate service)                    │
└─────────────────────────────────────────────────────────────┘
```

**Database:** MongoDB Atlas (shared by both Backend and AI Backend)  
**File Storage:** Google Drive API / local uploads directory

---

## Prerequisites

Install before beginning:

- **Node.js 20+** — `node --version`
- **Python 3.11+** — `python --version`
- **npm 10+** — `npm --version`
- **Git** — `git --version`
- **MongoDB** (local) or MongoDB Atlas connection string
- **Tesseract OCR** (for AI Backend) — [Installation guide](https://tesseract-ocr.github.io/tessdoc/Installation.html)

---

## Local Development Setup

### 1. Clone the repository

```bash
git clone https://github.com/your-org/edunexus.git
cd edunexus
```

### 2. Backend setup

```bash
cd backend
cp .env.example .env
# Edit .env with your local values (see Environment Variables section)
npm install
npm run dev   # Starts nodemon on port 5000
```

### 3. AI Backend setup

```bash
cd ai_backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

cp .env.example .env
# Edit .env with your local values
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 4. Frontend setup

```bash
cd frontend
cp .env.example .env
# Set REACT_APP_API_URL=http://localhost:5000
npm install
npm start   # Starts on port 3000
```

### 5. Verify everything is running

```bash
# Backend health
curl http://localhost:5000/health

# Backend readiness (requires MongoDB to be running)
curl http://localhost:5000/ready

# AI Backend health
curl http://localhost:8000/health

# Frontend
open http://localhost:3000
```

Default admin credentials (seeded on first start):
- **Email:** `admin@edunexus.com`
- **Password:** `admin123` (change immediately)

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `JWT_SECRET` | ✅ | JWT signing secret (min 32 chars) |
| `JWT_REFRESH_SECRET` | ✅ | Refresh token secret |
| `JWT_EXPIRES_IN` | ✅ | Token TTL (e.g. `15m`) |
| `FRONTEND_URL` | ✅ | Frontend URL for CORS |
| `ALLOWED_ORIGINS` | ✅ | Comma-separated allowed origins |
| `PYTHON_AI_URL` | ✅ | AI backend URL (e.g. `http://localhost:8000/api/v1`) |
| `GOOGLE_CLIENT_ID` | ⚠️ | Google OAuth client ID (Drive integration) |
| `GOOGLE_CLIENT_SECRET` | ⚠️ | Google OAuth secret |
| `OPENROUTER_API_KEY` | ⚠️ | OpenRouter API key for AI features |
| `PORT` | Optional | Server port (default: `5000`) |
| `NODE_ENV` | Optional | `development` / `production` / `test` |

### AI Backend (`ai_backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | Same MongoDB as backend |
| `OPENROUTER_API_KEY` | ✅ | OpenRouter API key |
| `AI_ENGINE_API_KEY` | ✅ | Internal API key (must match backend) |
| `ENVIRONMENT` | Optional | `development` / `production` |

---

## Repository Structure

```
edunexus/
├── .github/workflows/        CI/CD pipelines
│   ├── ci.yml               Quality gate (tests + build)
│   ├── deploy-production.yml Production deployment
│   └── security-scan.yml    Weekly security scanning
│
├── backend/                  Node.js API
│   ├── config/              Configuration (env, db, metrics, cache)
│   ├── middleware/           Express middleware (auth, rbac, security, observability)
│   ├── models/              Mongoose schemas (19 models)
│   ├── routes/              Express routers (26 route files)
│   ├── services/            Business logic services
│   ├── scripts/             Database migrations, utilities
│   ├── tests/               Jest tests (unit, integration, security)
│   └── utils/               Shared utilities (logger, circuit breaker)
│
├── ai_backend/               Python FastAPI service
│   ├── app/api/             FastAPI route handlers
│   ├── app/services/        AI processing services (12 domains)
│   ├── app/models/          Pydantic schemas
│   └── tests/               Pytest test suite
│
├── frontend/                 React SPA
│   └── src/
│       ├── components/      Reusable components
│       ├── pages/           Route-level pages (admin, faculty, student, ai)
│       ├── hooks/           Custom React hooks (incl. useFeatureFlag)
│       ├── contexts/        React Context providers
│       ├── services/        API client modules
│       └── styles/          Global CSS
│
├── deploy/                   Deployment configurations
│   ├── docker-compose.prod.yml
│   ├── docker-compose.dev.yml
│   └── nginx/
│
└── docs/                     Technical documentation
```

---

## Adding a New API Endpoint

### 1. Create or update a route file

```javascript
// backend/routes/myFeature.js
const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");

router.get("/", authenticateToken, authorizeRoles("admin"), async (req, res) => {
  try {
    // Your logic here
    res.json({ success: true, data: [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
```

### 2. Mount in server.js

```javascript
const myFeatureRoutes = require("./routes/myFeature");
app.use("/api/my-feature", myFeatureRoutes);
```

### 3. Add to API Reference

Update `docs/API_REFERENCE.md` with the new endpoint specification.

---

## Adding a Database Migration

```javascript
// backend/scripts/migrations/004_my_change.js
const migrationId = "004_my_change";

async function up(db) {
  await db.collection("mycollection").createIndex({ fieldName: 1 });
  console.log("  ✓ Index created");
}

async function down(db) {
  await db.collection("mycollection").dropIndex({ fieldName: 1 });
}

module.exports = { migrationId, up, down };
```

Run: `cd backend && npm run migrate`

---

## Adding a Feature Flag

```javascript
// In a route handler:
const { requireFeature } = require("../middleware/featureGate");

router.get("/advanced", authenticateToken, requireFeature("my_new_feature"), handler);
```

Create the flag via API:
```bash
POST /api/features
{ "name": "my_new_feature", "displayName": "My New Feature", "description": "...", "enabled": false }
```

---

## Testing

### Run all tests
```bash
cd backend && npm test
cd ai_backend && pytest tests/ -v
cd frontend && npm test
```

### Run specific test suites
```bash
# Backend unit tests only
cd backend && npm run test:unit

# Backend integration tests
cd backend && npm run test:integration

# Security tests
cd backend && npm run test:security

# With coverage report
cd backend && npm test -- --coverage
```

### Test file locations
- `backend/tests/unit/` — Unit tests for individual functions
- `backend/tests/integration/` — Integration tests using in-memory MongoDB
- `backend/tests/security/` — Auth and RBAC security tests
- `ai_backend/tests/` — Python pytest test suite

---

## Code Style

### Backend (JavaScript)
- **Linting:** ESLint (see `backend/.eslintrc.json`)
- **Conventions:** `camelCase` variables, `PascalCase` models, `kebab-case` file names
- **Logging:** Always use `logger` from `utils/logger.js` — never `console.log`
- **Error handling:** Use `try/catch` in every async route handler, return structured `{ error }` responses
- **Tracing:** Include `req.traceId` in all logger calls for request correlation

### AI Backend (Python)
- **Style:** PEP 8, type hints everywhere
- **Logging:** Use Python `logging` module with structured format
- **Error handling:** FastAPI `HTTPException` with descriptive detail messages

### Frontend (React)
- **Hooks:** Use custom hooks in `src/hooks/` for reusable logic
- **Feature flags:** Use `useFeatureFlag()` hook before rendering optional features
- **API calls:** Use service modules in `src/services/` — never fetch directly in components

---

## PR & Release Process

1. Create feature branch from `develop`: `git checkout -b feat/my-feature`
2. Write code + tests
3. Run `cd backend && npm test` — all tests must pass
4. Run `cd backend && node scripts/release-checklist.js` — no failures
5. Open PR to `develop`
6. CI pipeline must pass (`ci.yml`)
7. After review + approval → merge to `develop`
8. For production release → PR from `develop` to `main`
9. Production deployment: trigger via GitHub Actions → deploy-production.yml

---

## Getting Help

| Resource | Location |
|---|---|
| Architecture diagrams | `docs/ENTERPRISE_ARCHITECTURE.md` |
| API Reference | `docs/API_REFERENCE.md` |
| Operations Runbook | `docs/OPERATIONS_RUNBOOK.md` |
| Admin Guide | `docs/ADMINISTRATOR_GUIDE.md` |

---

*Welcome to the team!*  
*Questions? Open an issue or ask in the team channel.*
