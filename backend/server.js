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

const express    = require("express");
const cors       = require("cors");
const path       = require("path");

const connectDB        = require("./config/db");
const { seedDefaultUsers } = require("./models/User");

// ── Route modules ──────────────────────────────────────────────────────────
const authRoutes      = require("./routes/auth");
const userRoutes      = require("./routes/users");
const studentRoutes   = require("./routes/students");
const activityRoutes  = require("./routes/activities");

// ──────────────────────────────────────────────────────────────────────────
// Express app setup
// ──────────────────────────────────────────────────────────────────────────

const app = express();

// CORS — allow the frontend origin (default: localhost:3000)
const allowedOrigins = [
  process.env.FRONTEND_URL || "http://localhost:3000",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: ${origin} not allowed`));
  },
  credentials: true,
}));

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
app.use("/auth",       authRoutes);

// User management  (paths like /api/users)
app.use("/api/users",  userRoutes);

// Student CRUD     (paths like /student, /student/:id, /export/excel …)
app.use("/student",    studentRoutes);
app.use("/export",     studentRoutes);   // export/excel, /csv, /json

// Activity records (paths like /activities, /activity/bulk, /export/activities …)
app.use("/",           activityRoutes);

// ── Global error handler ───────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("🔥 Unhandled Error:", err.message);
  res.status(500).json({ error: "Internal Server Error", details: err.message });
});

// ── Bootstrap ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

(async () => {
  await connectDB();
  await seedDefaultUsers();

  app.listen(PORT, "localhost", () => {
    console.log(`✓ Server running on http://localhost:${PORT}`);
    console.log("✓ Routes: /auth  /api/users  /student  /activities");
  });
})();
