/**
 * routes/queue.js — Processing queue API endpoints.
 *
 * GET    /api/queue           — List user's jobs (with optional status filter)
 * GET    /api/queue/stats     — Queue statistics (admin)
 * GET    /api/queue/:id       — Get job status
 * POST   /api/queue/:id/retry — Retry a failed job
 * DELETE /api/queue/:id       — Cancel/delete a job
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const {
  getUserJobs,
  getQueueStats,
  retryJob,
} = require("../services/queueService");
const ProcessingJob = require("../models/ProcessingJob");

// ── GET /api/queue — List user's jobs ─────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { status, limit } = req.query;
    const query = { userId: req.user.userId };

    // Admin can see all jobs in their institute
    const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(req.user.role);
    if (isAdmin && req.user.instituteName) {
      delete query.userId;
      query.instituteId = req.user.instituteName;
    }

    if (status) query.status = status;

    const jobs = await ProcessingJob.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit) || 50)
      .lean();

    res.json({ success: true, jobs });
  } catch (err) {
    console.error("GET /api/queue error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── GET /api/queue/stats — Queue statistics (admin only) ──────────────────
router.get(
  "/stats",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const instituteId = req.user.role === "super_admin" ? null : req.user.instituteName;
      const stats = await getQueueStats(instituteId);
      res.json({ success: true, ...stats });
    } catch (err) {
      console.error("GET /api/queue/stats error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── GET /api/queue/:id — Get specific job ─────────────────────────────────
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const job = await ProcessingJob.findById(req.params.id).lean();
    if (!job) {
      return res.status(404).json({ success: false, error: "Job not found" });
    }
    // Users can only see their own jobs; admins can see institute jobs
    const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(req.user.role);
    if (!isAdmin && job.userId !== req.user.userId) {
      return res.status(403).json({ success: false, error: "Access denied" });
    }
    res.json({ success: true, job });
  } catch (err) {
    console.error("GET /api/queue/:id error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── POST /api/queue/:id/retry — Retry a failed job ───────────────────────
router.post("/:id/retry", authenticateToken, async (req, res) => {
  try {
    const job = await ProcessingJob.findById(req.params.id);
    if (!job) {
      return res.status(404).json({ success: false, error: "Job not found" });
    }
    if (job.userId !== req.user.userId) {
      return res.status(403).json({ success: false, error: "Access denied" });
    }
    const retried = await retryJob(req.params.id);
    res.json({ success: true, job: retried });
  } catch (err) {
    console.error("POST /api/queue/:id/retry error:", err.message);
    res.status(400).json({ success: false, error: err.message });
  }
});

// ── DELETE /api/queue/:id — Cancel/delete a job ──────────────────────────
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const job = await ProcessingJob.findById(req.params.id);
    if (!job) {
      return res.status(404).json({ success: false, error: "Job not found" });
    }
    const isAdmin = ["super_admin", "university_admin", "institute_admin", "admin"].includes(req.user.role);
    if (!isAdmin && job.userId !== req.user.userId) {
      return res.status(403).json({ success: false, error: "Access denied" });
    }
    // Only allow cancellation of waiting or failed jobs
    if (job.status === "processing") {
      return res.status(400).json({ success: false, error: "Cannot cancel a job that is currently processing" });
    }
    await ProcessingJob.deleteOne({ _id: req.params.id });
    res.json({ success: true, message: "Job deleted" });
  } catch (err) {
    console.error("DELETE /api/queue/:id error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
