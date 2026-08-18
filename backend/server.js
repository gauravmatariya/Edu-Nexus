/**
 * server.js — Application entry point.
 *
 * Step 12: Production Hardening.
 *  - Startup diagnostics (safe config summary, no secret values)
 *  - /health/* liveness + readiness + provider + AI subsystem endpoints
 *  - Per-endpoint rate limiting (chat, agent tasks, file upload, bulk actions)
 *  - Log redaction (all transports)
 *  - Previous: Central env validation, observability, circuit breakers,
 *    graceful shutdown, backup scheduler, SSE, agent task worker (Step 11)
 */

// env.js must be the VERY FIRST require — validates all env vars
const { env }       = require("./config/env");

const express       = require("express");
const cors          = require("cors");
const path          = require("path");
const compression   = require("compression");
const helmet        = require("helmet");
const rateLimit     = require("express-rate-limit");
const mongoSanitize = require("express-mongo-sanitize");
const logger        = require("./utils/logger");
const { requestTracer, performanceTracer, metricsHandler } = require("./middleware/observability");
const { sanitizeOutput, requireHttps, validateContentType } = require("./middleware/security");
const { printStartupDiagnostics } = require("./config/startupDiagnostics");  // Step 12

const connectDB        = require("./config/db");
const { seedDefaultUsers } = require("./models/User");

// ── Route modules ──────────────────────────────────────────────────────────
const authRoutes           = require("./routes/auth");
const userRoutes           = require("./routes/users");
const studentRoutes        = require("./routes/students");
const dashboardRoutes      = require("./routes/dashboard");
const moduleRoutes         = require("./routes/modules");
const importedFilesRoutes  = require("./routes/importedFiles");
const recordsRoutes        = require("./routes/records");        // { router, cache }
const exportReportRoutes   = require("./routes/exportReport");
const googleDriveRoutes    = require("./routes/googleDrive");
const bundlesRoutes        = require("./routes/bundles");
const sseRoutes            = require("./routes/sse");            // Phase 4: SSE real-time events
const { setupSwagger }     = require("./config/swagger");

// ──────────────────────────────────────────────────────────────────────────
// Express app setup
// ──────────────────────────────────────────────────────────────────────────
const app = express();

// ── CRITICAL: Trust proxy — MUST be before rate limiters and CORS ──────────
// When deployed behind a reverse proxy (Render, Vercel, Nginx, Heroku, etc.)
// the real client IP is in X-Forwarded-For. Without this, express-rate-limit
// v8 throws: "ValidationError: The 'X-Forwarded-For' header is set but the
// Express 'trust proxy' setting is false" → ALL requests return 500.
//
// Setting specific internal subnets ensures we only trust Render's internal load balancers
// and prevents blindly trusting the first proxy hop from arbitrary sources.
app.set("trust proxy", ["loopback", "linklocal", "uniquelocal"]);

// Enable Swagger UI documentation at /api-docs and /docs
setupSwagger(app);

// ── RAW REQUEST LOGGER — disabled for production performance ────────────────
// Morgan (below) already logs every request in combined format. Uncomment for
// deep debugging only:
// app.use((req, res, next) => {
//   console.log(`[REQ] ${req.method} ${req.originalUrl} | origin: ${req.headers.origin || "none"}`);
//   next();
// });

// ── CORS ───────────────────────────────────────────────────────────────────
const allowedOrigins = process.env.ALLOWED_ORIGINS 
  ? process.env.ALLOWED_ORIGINS.split(",").map(o => o.trim())
  : [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:5173"
    ];

app.options(/.*/, cors()); 
app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);

    if (allowedOrigins.indexOf(origin) !== -1 || allowedOrigins.includes("*")) {
      return callback(null, true);
    }

    // Automatically allow all Vercel deployment preview and production domains (*.vercel.app)
    if (/\.vercel\.app$/.test(origin)) {
      return callback(null, true);
    }

    callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-no-compression"],
}));

// Security and Performance Middleware (applied after CORS)
app.use(helmet({
  // Allow cross-origin resource loading (required for API responses to reach Vercel frontend)
  crossOriginResourcePolicy: false,
}));
app.use(compression({
  level: 6,
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  },
}));

// Phase 10: Structured request tracing (replaces morgan)
app.use(requestTracer);
app.use(performanceTracer);
app.use(requireHttps);
app.use(sanitizeOutput);
app.use(validateContentType);

// Workaround for Express 5 where req.query is read-only
app.use((req, res, next) => {
  if (req.body) mongoSanitize.sanitize(req.body);
  if (req.query) mongoSanitize.sanitize(req.query);
  if (req.params) mongoSanitize.sanitize(req.params);
  if (req.headers) mongoSanitize.sanitize(req.headers);
  next();
});

// Rate Limiting — only applied to /api and /auth prefixes, NOT to /login
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000,
  message: "Too many requests from this IP, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", limiter);
app.use("/auth", limiter);

// Body parsers — 10 MB for JSON (file uploads handled by multer separately)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Serve uploaded local files (fallback when Google Drive is not connected)
app.use("/uploads", express.static(path.join(__dirname, "uploads"), {
  maxAge: '1d',            // Browser caches static files for 1 day
  etag: true,
  lastModified: true,
}));

// ── Health & Readiness Endpoints ─────────────────────────────────────────
// /health  — LIVENESS: always 200 if process is alive (used by load balancers)
// /ready   — READINESS: 200 only if DB is connected and critical services ready
// /ping    — Simple keep-alive
// /api/metrics — Operational metrics (admin-only, mounted after auth routes)

let _dbReady = env.NODE_ENV === "test"; // Set to true after successful DB connection (or immediately in test mode)

app.get("/health", (req, res) => {
  res.json({
    status:  "ok",
    uptime:  process.uptime(),
    version: process.env.npm_package_version || "1.0.0",
    env:     env.NODE_ENV,
  });
});

app.get("/ready", (req, res) => {
  const mongoose = require("mongoose");
  const dbOk = mongoose.connection.readyState === 1;

  if (!dbOk) {
    return res.status(503).set("Retry-After", "5").json({
      status:  "not_ready",
      reason:  "Database not connected",
      db:      "disconnected",
    });
  }

  res.json({
    status:   "ready",
    db:       "connected",
    uptime:   process.uptime(),
  });
});

app.get("/ping", (req, res) => res.status(200).send("pong"));

// ── Startup Gate — block /api/* until DB is ready ──────────────────────────
app.use("/api", (req, res, next) => {
  if (!_dbReady && env.NODE_ENV !== "test") {
    return res.status(503).set("Retry-After", "5").json({
      error:   "Service starting up. Please retry in a few seconds.",
      code:    "SERVICE_STARTING",
    });
  }
  next();
});


// ── Route mounting ─────────────────────────────────────────────────────────

// Auth (signup / login)
app.use("/",           authRoutes);

// ── Google Drive (multi-user OAuth + file operations) ──
// Handles: GET /auth/google, GET /auth/google/callback,
//          GET /auth/google/status, GET /auth/user,
//          DELETE /auth/google/disconnect,
//          POST /api/drive/upload, DELETE /api/drive/file/:fileId
app.use("/",           googleDriveRoutes);

// User management
app.use("/api/users",  userRoutes);

// Student CRUD
app.use("/student",    studentRoutes);
app.use("/export",     studentRoutes);

// Dashboard, modules, imported files, records, export
app.use("/api/dashboard",      dashboardRoutes);
app.use("/api/modules",        moduleRoutes);
app.use("/api/imported-files", importedFilesRoutes);
app.use("/",           recordsRoutes.router || recordsRoutes);
app.use("/api/export",         exportReportRoutes);

// Notifications
const notificationsRoutes = require("./routes/notifications");
app.use("/api/notifications", notificationsRoutes);

// Assigned Modules (institute-isolated module delivery)
const assignedModulesRoutes = require("./routes/assignedModules");
app.use("/api/assigned-modules", assignedModulesRoutes);

// AI Manager (document analysis + module generation)
const aiManagerRoutes = require("./routes/aiManager");
const { analyticsProxy, intelligenceRouter } = require("./routes/aiManager");
app.use("/api/ai", aiManagerRoutes);
app.use("/api/ai", analyticsProxy);
app.use("/api/ai", intelligenceRouter);
app.use("/api/ai/analytics", analyticsProxy);

// Document Lifecycle (Replaces disconnected uploads)
const documentsRoutes = require("./routes/documents");
app.use("/api/documents", documentsRoutes);

// Bundles API (Phase 5) — bundlesRoutes declared at top of file
app.use("/api/bundles", bundlesRoutes);

// Phase 4: Server-Sent Events (real-time sync for Data Manager, workflow, module updates)
app.use("/api/sse", sseRoutes);


// Template Export (export filled data in original document format)
const templateExportRoutes = require("./routes/templateExport");
app.use("/api/modules", templateExportRoutes);

// Knowledge Base (Enterprise Knowledge Base APIs)
const knowledgeRoutes = require("./routes/knowledge");
app.use("/api/knowledge", knowledgeRoutes);

// AI Smart Auto Fill Engine (Phase 3)
const autoFillRoutes = require("./routes/autoFill");
app.use("/api/autofill", autoFillRoutes);

// AI Copilot & Recommendation Engine (Enterprise Advisory)
const copilotRoutes = require("./routes/copilot");
app.use("/api/copilot", copilotRoutes);

// AI Chat Interface (Phase: Agent Runtime Foundation)
const chatRoutes = require("./routes/chat");
app.use("/api/chat", chatRoutes);

// Agent Runtime Diagnostic (dev-only; auto-disabled in production)
const agentRoutes = require("./routes/agent");
app.use("/api/agent", agentRoutes);

// Step 11: Long-running agent task management
const { agentTaskCreateLimiter, agentTaskActionLimiter } = require("./middleware/agentRateLimiter");
const agentTasksRoutes = require("./routes/agentTasks");
app.use("/api/agent-tasks", agentTasksRoutes);

// Step 12: Health endpoints (liveness, readiness, providers, AI subsystem)
const healthRoutes = require("./routes/health");
app.use("/health", healthRoutes);

// ── Step 4: Internal AI Tool Endpoints (service-to-service only) ──────────
// Requires x-internal-api-key header. NOT a public endpoint.
// Called by the Python Tool Layer via NodeInternalClient.
const internalAIRoutes = require("./routes/internalAI");
app.use("/internal/ai", internalAIRoutes);

// ── Step 8: Internal AI Action Endpoints (write operations) ───────────────
// Controlled write actions: module create/update/send, submission, notifications.
// Same x-internal-api-key auth. NOT public. Never exposes passwords or roles.
const internalAIActionsRoutes = require("./routes/internalAIActions");
app.use("/internal/ai/action", internalAIActionsRoutes);

// Institutional Intelligence Analytics
const analyticsRoutes = require("./routes/analytics");
app.use("/api/analytics", analyticsRoutes);

// Processing Queue (Phase 5)
const queueRoutes = require("./routes/queue");
app.use("/api/queue", queueRoutes);

// Enterprise AI Analytics (Phase 5)
const enterpriseStatsRoutes = require("./routes/enterpriseStats");
app.use("/api/enterprise", enterpriseStatsRoutes);

// (Legacy AI routes removed)

// AI Search Engine (Final Phase)
const searchRoutes = require("./routes/search");
app.use("/api/search", searchRoutes);

// AI Report Generator (Final Phase)
const reportRoutes = require("./routes/reportGenerator");
app.use("/api/reports", reportRoutes);

// Backup & Recovery (Final Phase)
const backupRoutes = require("./routes/backup");
app.use("/api/backup", backupRoutes);

// Background Insights (Final Phase)
const insightsRoutes = require("./routes/insights");
app.use("/api/insights", insightsRoutes);

// AI Suggestions (proxied to Python AI copilot/recommendations)
const suggestionsRoutes = require("./routes/suggestions");
app.use("/api/suggestions", suggestionsRoutes);

// ── Phase 11: Enterprise Production Maturity ───────────────────────────────

// Governance & Change Management
const governanceRoutes = require("./routes/governance");
app.use("/api/governance", governanceRoutes);

// Comprehensive Health Dashboard
const healthDashboardRoutes = require("./routes/healthDashboard");
app.use("/api/health", healthDashboardRoutes);

// Proactive Maintenance Engine
const maintenanceRoutes = require("./routes/maintenance");
app.use("/api/maintenance", maintenanceRoutes);

// Feature Flag System
const featureFlagsRoutes = require("./routes/featureFlags");
app.use("/api/features", featureFlagsRoutes);

// Institutional Onboarding
const onboardingRoutes = require("./routes/onboarding");
app.use("/api/onboarding", onboardingRoutes);

// ── Phase: Enterprise Document Lifecycle Management ────────────────────────

// Unified Export Engine (multi-strategy: TEMPLATE_REPLICA, ACCREDITATION_PACK, etc.)
const exportsRoutes = require("./routes/exports");
app.use("/api/exports", exportsRoutes);

// Intelligent Archival Management (archive, restore, retention, packages)
const archivalRoutes = require("./routes/archival");
app.use("/api/archival", archivalRoutes);

// Data Integrity Verification (on-demand + batch + audit chain)
const integrityRoutes = require("./routes/integrity");
app.use("/api/integrity", integrityRoutes);



// ── Metrics endpoint (admin-only) ─────────────────────────────────────────
const { authenticateToken, authorizeRoles } = require("./middleware/auth");
app.get("/api/metrics", authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin"),
  metricsHandler
);

// ── Global error handler ───────────────────────────────────────────────────
const errorHandler = require("./middleware/errorHandler");
app.use(errorHandler);

// ── Bootstrap ─────────────────────────────────────────────────────────────

const { seedDefaultModules }   = require("./models/Module");
const { seedDefaultMappings }  = require("./models/FieldMapping");
const { startWorker: startQueueWorker }     = require("./services/queueService");
const { startBackgroundService }            = require("./services/backgroundService");
const { startScheduledBackups }             = require("./services/backupService");
const { startDetector: startAnomalyDetector } = require("./services/anomalyDetector");
const { runAnalysis: runMaintenanceAnalysis } = require("./services/maintenanceAnalyzer");
const { scheduleCron: scheduleArchivalCron } = require("./services/archivalEngine");
const { scheduleBinAutoPurge } = require("./services/binAutoPurge");
// Step 11: Agent task background worker
const { startWorker: startAgentTaskWorker } = require("./agent/tasks/AgentTaskWorker");

if (env.NODE_ENV !== "test") {
  // Start listening FIRST — Render/cloud sees a running process immediately.
  // /api/* is blocked by the startup gate until DB is ready.
  const PORT    = env.PORT;
  const _server = app.listen(PORT, () => {
    // Step 12: Print safe startup diagnostics (no secret values)
    printStartupDiagnostics();

    logger.info("🚀 Server running", {
      port:        PORT,
      environment: env.NODE_ENV,
      frontend:    env.FRONTEND_URL,
      aiBackend:   env.PYTHON_AI_URL,
    });

    // Render keep-alive ping (prevents spin-down on free tier)
    const selfUrl = env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
    setInterval(() => {
      fetch(`${selfUrl}/ping`).catch(() => {});
    }, 10 * 60 * 1000).unref();
  });

  // Track open connections for graceful drain
  const _connections = new Set();
  _server.on("connection", (conn) => {
    _connections.add(conn);
    conn.on("close", () => _connections.delete(conn));
  });

  // Connect DB and seed data
  (async () => {
    try {
      await connectDB();
      await Promise.all([
        seedDefaultUsers(),
        seedDefaultModules(),
        seedDefaultMappings(),
      ]);
      logger.info("✅ Database ready and default data seeded.");

      // Mark DB as ready — releases startup gate
      _dbReady = true;

      // Start background services
      startQueueWorker();
      startBackgroundService();
      startScheduledBackups();

      // Step 11: Start agent task worker
      startAgentTaskWorker();

      // Phase 11: Start anomaly detection
      startAnomalyDetector();

      // Enterprise Document Lifecycle: Register nightly archival cron (02:00 AM)
      scheduleArchivalCron();

      // Smart Bin Auto-Purge: Nightly 02:30 AM — purges blank/duplicate bin data after 15 days
      scheduleBinAutoPurge();

      // Phase 11: Run initial maintenance analysis after 2 min warm-up
      setTimeout(() => {
        runMaintenanceAnalysis().catch(err =>
          logger.warn("Initial maintenance analysis error", { err: err.message })
        );
      }, 2 * 60 * 1000).unref();

      logger.info("✅ All background services started (incl. Phase 11 anomaly detector + maintenance analyzer).");
    } catch (err) {
      logger.error("❌ DB init error (server still running — requests return 503)", { err: err.message });
    }
  })();

  // ── Graceful Shutdown with connection drain ───────────────────────────────
  const shutdown = (signal) => {
    logger.info(`Graceful shutdown initiated (${signal})...`);
    _dbReady = false; // Stop accepting new API requests

    // Stop accepting new connections
    _server.close(async () => {
      logger.info("HTTP server closed — draining existing connections...");

      // Force-close remaining connections after 10s
      const forceClose = setTimeout(() => {
        logger.warn("Forcing close of remaining connections");
        _connections.forEach((conn) => conn.destroy());
      }, 10_000);

      forceClose.unref();

      try {
        const mongoose = require("mongoose");
        await mongoose.connection.close(false);
        logger.info("MongoDB connection closed.");
        process.exit(0);
      } catch (err) {
        logger.error("Error during MongoDB disconnection", { err: err.message });
        process.exit(1);
      }
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT",  () => shutdown("SIGINT"));
}

// Handle unhandled promise rejections — log but don't crash in production
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled Promise Rejection", { reason: String(reason) });
  if (env.NODE_ENV !== "production") process.exit(1);
});

// Export Express app for Supertest integration/security tests.
// Supertest creates its own ephemeral server; this does not conflict with
// the _server started above (which is .unref()'d in test mode via jest --forceExit).
module.exports = app;
