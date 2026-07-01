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

// ──────────────────────────────────────────────────────────────────────────
// Express app setup
// ──────────────────────────────────────────────────────────────────────────
const app = express();

// ── RAW REQUEST LOGGER — must be the absolute first middleware ──────────────
// This fires before cors, helmet, or any route so every inbound request is
// visible in Render logs even if a later middleware terminates the request.
app.use((req, res, next) => {
  console.log(`[REQ] ${req.method} ${req.originalUrl} | origin: ${req.headers.origin || "none"}`);
  next();
});

// ── CORS ───────────────────────────────────────────────────────────────────
// Must come before helmet, morgan, rate limiters, and all routes.
// cors v2.8.6 + Express 5: passing callback(null, false) for an unmatched
// origin causes cors to send a 403 with no CORS headers on OPTIONS preflights,
// which the browser treats as a CORS error and blocks the POST entirely.
// Fix: allow all origins but strip credentials for non-whitelisted ones,
// OR use a permissive preflight handler. We use the explicit preflight approach.
const allowedOrigins = [
  "https://edu-nexus-2f56.vercel.app",
  "http://localhost:3000",
  process.env.FRONTEND_URL,  // Extra origin from Render env (optional)
].filter(Boolean);

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, curl, server-to-server)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    // IMPORTANT: return false (not an Error) so cors skips headers without
    // terminating the request with a 403 or throwing to the error handler.
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204, // Some legacy browsers choke on 204
  preflightContinue: false,  // cors itself handles OPTIONS and sends 204
};

// Apply cors globally — this also handles OPTIONS preflights automatically
// because preflightContinue is false (the default).
app.use(cors(corsOptions));

// Security and Performance Middleware (applied after CORS)
app.use(helmet({
  // Allow cross-origin resource loading (required for API responses to reach Vercel frontend)
  crossOriginResourcePolicy: false,
}));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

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

// Body parsers
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Serve uploaded local files (fallback when Google Drive is not connected)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// ── Health check ───────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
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


// ── Global error handler ───────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("🔥 Unhandled Error:", err.message);
  res.status(500).json({ error: "Internal Server Error", details: err.message });
});

// ── Bootstrap ─────────────────────────────────────────────────────────────

const { seedDefaultModules } = require("./models/Module");

// Start listening FIRST so Render always sees a running server.
// MongoDB connection happens after — routes that need the DB will fail
// gracefully with a 503 if the DB isn't ready yet.
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`   Environment: ${process.env.NODE_ENV || "development"}`);
  console.log(`   Frontend:    ${process.env.FRONTEND_URL || "http://localhost:3000"}`);
});

// Connect DB and seed data after server is already listening
(async () => {
  try {
    await connectDB();
    await seedDefaultUsers();
    await seedDefaultModules();
    console.log("✅ Database ready and default data seeded.");
  } catch (err) {
    console.error("❌ DB init error (server still running):", err.message);
  }
})();
