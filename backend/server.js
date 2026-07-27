/**
 * server.js — Application entry point.
 *
 * Responsibilities:
 *  1. Load environment variables
 *  2. Create and configure the Express app
 *  3. Connect to MongoDB
 *  4. Mount route modules
 *  5. Start the HTTP server
 *
 * All business logic lives in:
 *  config/       — db, activityStore
 *  models/       — User, Student
 *  middleware/   — auth, upload
 *  services/     — driveService
 *  routes/       — auth, users, students, activities
 */

require("dotenv").config();

const express       = require("express");
const cors          = require("cors");
const path          = require("path");
const compression   = require("compression");
const helmet        = require("helmet");
const morgan        = require("morgan");
const rateLimit     = require("express-rate-limit");
const mongoSanitize = require("express-mongo-sanitize");
const logger        = require("./utils/logger");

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

// ──────────────────────────────────────────────────────────────────────────
// Express app setup
// ──────────────────────────────────────────────────────────────────────────
const app = express();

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
  threshold: 1024,        // Don't compress responses < 1 KB
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  },
}));
app.use(morgan(process.env.NODE_ENV === "production" ? "tiny" : "dev", {
  stream: { write: (message) => logger.info(message.trim()) }
}));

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

// ── Health check ───────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

app.get("/ping", (req, res) => res.status(200).send("pong"));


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
const { analyticsProxy } = require("./routes/aiManager");
app.use("/api/ai", aiManagerRoutes);
app.use("/api/ai/analytics", analyticsProxy);

// Document Lifecycle (Replaces disconnected uploads)
const documentsRoutes = require("./routes/documents");
app.use("/api/documents", documentsRoutes);

// Bundles API (Phase 5) — bundlesRoutes declared at top of file
app.use("/api/bundles", bundlesRoutes);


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

// AI Chat Interface
const chatRoutes = require("./routes/chat");
app.use("/api/chat", chatRoutes);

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


// ── Global error handler ───────────────────────────────────────────────────
const errorHandler = require("./middleware/errorHandler");
app.use(errorHandler);

// ── Bootstrap ─────────────────────────────────────────────────────────────

const { seedDefaultModules } = require("./models/Module");
const { seedDefaultMappings } = require("./models/FieldMapping");
const { startWorker: startQueueWorker } = require("./services/queueService");
const { startBackgroundService } = require("./services/backgroundService");

// Start listening FIRST so Render always sees a running server.
// MongoDB connection happens after — routes that need the DB will fail
// gracefully with a 503 if the DB isn't ready yet.
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`   Environment: ${process.env.NODE_ENV || "development"}`);
  logger.info(`   Frontend:    ${process.env.FRONTEND_URL || "http://localhost:3000"}`);
  
  // ── Render Keep-Alive Ping ───────────────────────────────────────────────
  const selfUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
  setInterval(() => {
    try {
      fetch(`${selfUrl}/ping`).catch(() => {});
    } catch (e) {
      // Ignore if fetch is not globally available in older Node
    }
  }, 10 * 60 * 1000); // 10 minutes
});

// Connect DB and seed data after server is already listening
(async () => {
  try {
    await connectDB();
    // Seed users, modules, and field mappings in parallel — independent operations
    await Promise.all([
      seedDefaultUsers(),
      seedDefaultModules(),
      seedDefaultMappings(),
    ]);
    logger.info("✅ Database ready and default data seeded.");
    // Start background workers after DB is ready
    startQueueWorker();
    startBackgroundService();
  } catch (err) {
    logger.error("❌ DB init error (server still running): %s", err.message);
  }
})();

// ── Graceful Shutdown ─────────────────────────────────────────────────────
const shutdown = () => {
  logger.info("Graceful shutdown initiated...");
  // Assuming a global 'server' reference could be kept, but here we just exit process
  // after attempting to disconnect from MongoDB.
  const mongoose = require("mongoose");
  mongoose.connection.close(false).then(() => {
    logger.info("MongoDB connection closed.");
    process.exit(0);
  }).catch(err => {
    logger.error("Error during MongoDB disconnection: %s", err.message);
    process.exit(1);
  });
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

