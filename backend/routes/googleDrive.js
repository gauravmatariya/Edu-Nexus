/**
 * routes/googleDrive.js — Multi-user Google Drive OAuth + file upload routes.
 *
 * GET  /auth/google                   → redirect user to Google consent screen
 * GET  /auth/google/callback          → exchange code for tokens, save to MongoDB
 * GET  /auth/google/status            → check if current user has Drive connected
 * DELETE /auth/google/disconnect      → revoke & clear user's Drive connection
 *
 * POST /api/drive/upload              → upload a file to the authenticated user's Drive
 * DELETE /api/drive/file/:fileId      → delete a file from the user's Drive
 */

const express = require("express");
const multer  = require("multer");
const router  = express.Router();

const { authenticateToken, authenticateDownload } = require("../middleware/auth");
const driveService                = require("../services/driveService");

// Multer — hold file in memory (no disk writes needed)
const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 50 * 1024 * 1024 },   // 50 MB max
});

// ═══════════════════════════════════════════════════════════════════════════
// OAuth flow
// ═══════════════════════════════════════════════════════════════════════════

/**
 * GET /auth/google
 * Redirects the logged-in user to Google's consent screen.
 * The user's UUID is encoded in the OAuth `state` parameter so the
 * callback knows which DB document to update — no session required.
 */
router.get("/auth/google", authenticateDownload, (req, res) => {
  try {
    // Encode userId in state so the callback can identify the user
    const state   = Buffer.from(JSON.stringify({ userId: req.user.userId })).toString("base64url");
    const authUrl = driveService.getAuthUrl(state);
    res.redirect(authUrl);
  } catch (err) {
    console.error("Google auth URL error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /auth/google/callback
 * Google redirects here after the user grants / denies consent.
 * Decodes state to get userId, exchanges code for tokens, saves to MongoDB,
 * then redirects to the frontend with a success or error flag.
 */
router.get("/auth/google/callback", async (req, res) => {
  const { code, state, error } = req.query;
  const FRONTEND = process.env.FRONTEND_URL || "edu-nexus-topaz.vercel.app";

  if (error) {
    console.warn("Google OAuth denied:", error);
    return res.redirect(`${FRONTEND}?drive=denied`);
  }

  if (!code || !state) {
    return res.redirect(`${FRONTEND}?drive=error&reason=missing_params`);
  }

  try {
    const { userId } = JSON.parse(Buffer.from(state, "base64url").toString("utf8"));
    const { email }  = await driveService.exchangeCodeAndSaveTokens(userId, code);

    // Redirect back to the frontend with success
    return res.redirect(`${FRONTEND}?drive=connected&account=${encodeURIComponent(email)}`);
  } catch (err) {
    console.error("Google callback error:", err.message);
    return res.redirect(`${FRONTEND}?drive=error&reason=${encodeURIComponent(err.message)}`);
  }
});

/**
 * GET /auth/google/status
 * Returns whether the current user has connected their Google Drive.
 */
router.get("/auth/google/status", authenticateToken, async (req, res) => {
  try {
    const status = await driveService.getStatusForUser(req.user.userId);
    res.json({ success: true, ...status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /google-status/:userId
 * Checks if the specified user has Google tokens stored.
 * Returns { connected: true/false }
 */
router.get("/google-status/:userId", authenticateToken, async (req, res) => {
  try {
    // Only allow checking own status (or if super_admin, could allow others, but strictly own for now)
    if (req.user.userId !== req.params.userId && req.user.role !== "super_admin") {
      return res.status(403).json({ error: "Unauthorized" });
    }
    const status = await driveService.getStatusForUser(req.params.userId);
    res.json({ connected: status.connected });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /auth/user
 * Returns the Google account email connected to the current user.
 * (Legacy endpoint — kept for frontend compatibility)
 */
router.get("/auth/user", authenticateToken, async (req, res) => {
  try {
    const status = await driveService.getStatusForUser(req.user.userId);
    res.json({ name: status.email, email: status.email, connected: status.connected });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /auth/google/disconnect
 * Revokes the user's Google OAuth token and clears it from MongoDB.
 */
router.delete("/auth/google/disconnect", authenticateToken, async (req, res) => {
  try {
    await driveService.disconnectUser(req.user.userId);
    res.json({ success: true, message: "Google Drive disconnected successfully." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// File operations
// ═══════════════════════════════════════════════════════════════════════════

/**
 * POST /api/drive/upload
 * Upload a file to the authenticated user's Google Drive.
 *
 * Request: multipart/form-data
 *   file      — the file field
 *   folderId  — (optional) target Drive folder ID
 *
 * Response:
 *   { success, fileId, fileName, webViewLink, webContentLink }
 */
router.post("/api/drive/upload", authenticateToken, upload.single("file"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file provided. Use field name 'file'." });
  }

  try {
    const result = await driveService.uploadFileForUser(
      req.user.userId,
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      req.body.folderId || null
    );

    res.status(201).json({
      success:        true,
      fileId:         result.fileId,
      fileName:       result.fileName,
      webViewLink:    result.webViewLink,
      webContentLink: result.webContentLink,
      mimeType:       result.mimeType,
      size:           result.size,
    });
  } catch (err) {
    console.error("Drive upload error:", err.message);

    if (err.message.includes("not connected Google Drive") || err.message.includes("not authorise")) {
      return res.status(403).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/drive/file/:fileId
 * Delete a file from the authenticated user's Google Drive.
 */
router.delete("/api/drive/file/:fileId", authenticateToken, async (req, res) => {
  try {
    await driveService.deleteFileForUser(req.user.userId, req.params.fileId);
    res.json({ success: true, message: "File deleted from Google Drive." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
