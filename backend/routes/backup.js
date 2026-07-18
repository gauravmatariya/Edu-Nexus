/**
 * routes/backup.js — Enterprise backup & recovery endpoints.
 *
 * POST   /api/backup/create  — Create a backup (admin only)
 * GET    /api/backup/list    — List available backups
 * POST   /api/backup/restore — Restore from a backup (admin only)
 */

const express = require("express");
const router  = express.Router();
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { createBackup, listBackups, restoreBackup } = require("../services/backupService");

// ── POST /api/backup/create ──────────────────────────────────────────────
router.post(
  "/create",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { userId } = req.user;
      const instituteId = req.user.instituteName || "";
      const result = await createBackup(userId, instituteId);
      res.json({ success: true, ...result });
    } catch (err) {
      console.error("POST /api/backup/create error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── GET /api/backup/list ─────────────────────────────────────────────────
router.get(
  "/list",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const instituteId = req.user.instituteName || "";
      const backups = await listBackups(instituteId);
      res.json({ success: true, backups });
    } catch (err) {
      console.error("GET /api/backup/list error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── POST /api/backup/restore ─────────────────────────────────────────────
router.post(
  "/restore",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin"),
  async (req, res) => {
    try {
      const { filename } = req.body;
      if (!filename) {
        return res.status(400).json({ success: false, error: "Backup filename is required." });
      }
      const { userId } = req.user;
      const instituteId = req.user.instituteName || "";
      const result = await restoreBackup(filename, userId, instituteId);
      res.json({ success: true, ...result });
    } catch (err) {
      console.error("POST /api/backup/restore error:", err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

module.exports = router;
