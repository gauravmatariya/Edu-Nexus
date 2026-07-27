/**
 * routes/auth.js — Authentication & session management routes.
 *
 * Phase 10: Hardened with account lockout, refresh token flow,
 * session management, and secure password change.
 *
 * Endpoints:
 *   POST   /signup                     — Public registration (student/faculty only)
 *   POST   /login                      — Authenticate, return access + refresh tokens
 *   POST   /api/auth/refresh           — Exchange refresh token for new access token
 *   POST   /api/auth/logout            — Revoke current session
 *   GET    /api/auth/sessions          — List active sessions (authenticated)
 *   DELETE /api/auth/sessions/:id      — Revoke a specific session
 *   POST   /api/auth/change-password   — Change password (invalidates all sessions)
 */

const express = require("express");
const router  = express.Router();
const bcrypt  = require("bcryptjs");
const crypto  = require("crypto");

const { User }                    = require("../models/User");
const { logAuditAsync }           = require("../services/auditService");
const { strictRateLimiter }       = require("../middleware/security");
const {
  authenticateToken,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  revokeToken,
}                                  = require("../middleware/auth");
const { env }                     = require("../config/env");
const logger                      = require("../utils/logger");
const metrics                     = require("../config/metrics");

/* ═══════════════════════════════════════════════════════════════════
 * POST /signup  — Rate-limited public registration
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/signup", strictRateLimiter, async (req, res) => {
  try {
    const {
      name, username, email, mobile, dob, enrollment_no,
      password, role, instituteName, department
    } = req.body;

    // Block admin role self-registration
    const adminRoles = ["super_admin", "university_admin", "institute_admin", "admin"];
    if (adminRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Administrator accounts cannot be created through public registration.",
      });
    }

    const allowedRoles = ["student", "faculty"];
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({ success: false, message: "Role must be 'student' or 'faculty'." });
    }

    const validInstitutes = ["UVPCE", "BSPP", "VMPatel"];
    if (!instituteName || !validInstitutes.includes(instituteName)) {
      return res.status(400).json({
        success: false,
        message: `Invalid or missing institute. Must be one of: ${validInstitutes.join(", ")}`,
      });
    }

    const VALID_DEPARTMENTS = ["CE", "IT", "Civil"];
    if (role === "faculty") {
      if (!department?.trim() || !VALID_DEPARTMENTS.includes(department.trim())) {
        return res.status(400).json({
          success: false,
          message: `Department required for faculty. Must be one of: ${VALID_DEPARTMENTS.join(", ")}`,
        });
      }
    }

    if (!name || !username || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing: name, username, email, password, role.",
      });
    }

    const [emailExists, usernameExists] = await Promise.all([
      User.findOne({ email: email.toLowerCase() }),
      User.findOne({ username: username.toLowerCase() }),
    ]);

    if (emailExists) return res.status(409).json({ success: false, message: "Email is already registered." });
    if (usernameExists) return res.status(409).json({ success: false, message: "Username is already taken." });

    if (enrollment_no?.trim()) {
      const enrollExists = await User.findOne({ enrollment_no: enrollment_no.trim() });
      if (enrollExists) return res.status(409).json({ success: false, message: "Enrollment number already exists." });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const newUser = await User.create({
      name: name.trim(),
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      mobile: mobile?.trim() || undefined,
      dob: dob ? new Date(dob) : undefined,
      enrollment_no: enrollment_no?.trim() || undefined,
      password: hashedPassword,
      passwordHistory: [hashedPassword],
      role,
      instituteName: instituteName.trim(),
      department: (role === "faculty" && department) ? department.trim() : "",
      created_at: new Date(),
    });

    logAuditAsync("user_created", newUser.userId, instituteName, `New ${role} registered`, {
      username: newUser.username,
      role,
      traceId: req.traceId,
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      userId:  newUser.userId,
    });
  } catch (err) {
    logger.error("Signup error", { err: err.message, traceId: req.traceId });
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || "field";
      return res.status(409).json({ success: false, message: `${field} already exists.` });
    }
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * POST /login  — Rate-limited authentication
 * Returns: { accessToken, refreshToken, user }
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/login", strictRateLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password || typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ success: false, message: "Username and password must be valid strings." });
    }

    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      metrics.inc("auth_failures");
      return res.status(401).json({ success: false, message: "Invalid username or password." });
    }

    // ── Account lockout check ────────────────────────────────────────────
    if (user.isLocked()) {
      const lockedUntil = user.lockedUntil;
      const retryAfter  = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      metrics.inc("auth_failures");
      logAuditAsync("login_failed", user.userId, user.instituteName,
        "Login attempted on locked account", { username: user.username, traceId: req.traceId });
      return res.status(423).json({
        success:    false,
        message:    "Account is temporarily locked due to too many failed attempts.",
        lockedUntil: lockedUntil.toISOString(),
        retryAfter,
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      metrics.inc("auth_failures");
      await user.recordFailedLogin(env.ACCOUNT_LOCKOUT_AFTER, env.ACCOUNT_LOCKOUT_MINS);

      logAuditAsync("login_failed", user.userId, user.instituteName,
        `Failed login attempt (${user.failedLoginAttempts}/${env.ACCOUNT_LOCKOUT_AFTER})`,
        { username: user.username, ip: req.ip, traceId: req.traceId });

      if (user.isLocked()) {
        return res.status(423).json({
          success: false,
          message: `Account locked for ${env.ACCOUNT_LOCKOUT_MINS} minutes after too many failed attempts.`,
        });
      }

      return res.status(401).json({ success: false, message: "Invalid password." });
    }

    // ── Successful login ─────────────────────────────────────────────────
    await user.resetLoginAttempts();

    // Ensure userId is persisted
    let finalUserId = user.userId;
    if (!finalUserId || (typeof user.$isDefault === "function" && user.$isDefault("userId"))) {
      finalUserId = finalUserId || crypto.randomUUID();
      await User.updateOne({ _id: user._id }, { $set: { userId: finalUserId } });
      user.userId = finalUserId;
    }

    const sessionId = crypto.randomUUID();
    const tokenPayload = {
      userId:        finalUserId,
      _id:           user._id.toString(),
      role:          user.role,
      instituteName: user.instituteName,
      username:      user.username,
      department:    user.department || "",
      permissions:   user.permissions || [],
      sessionId,
    };

    const accessToken  = generateAccessToken(tokenPayload);
    const refreshToken = generateRefreshToken({ userId: finalUserId, sessionId });

    // Track session
    user.addSession({
      sessionId,
      ip:         req.ip || "",
      deviceInfo: (req.headers["user-agent"] || "").slice(0, 200),
      expiresAt:  new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7d
    }, env.MAX_CONCURRENT_SESSIONS);

    await user.save();

    logAuditAsync("login", finalUserId, user.instituteName, "User logged in", {
      username:  user.username,
      role:      user.role,
      sessionId,
      ip:        req.ip,
      traceId:   req.traceId,
    });

    return res.json({
      success: true,
      // Backward-compatible: keep token field for existing frontend
      token:        accessToken,
      accessToken,
      refreshToken,
      _id:          user._id.toString(),
      role:         user.role,
      instituteName: user.instituteName || "",
      userId:       finalUserId,
      mongoId:      user._id.toString(),
      user: {
        _id:          user._id.toString(),
        name:         user.name,
        username:     user.username,
        email:        user.email,
        role:         user.role,
        instituteName: user.instituteName || "",
        department:   user.department || "",
      },
    });
  } catch (err) {
    logger.error("Login error", { err: err.message, traceId: req.traceId });
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * POST /api/auth/refresh  — Exchange refresh token for new access token
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/api/auth/refresh", strictRateLimiter, async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ error: "Refresh token required." });
  }

  try {
    const decoded = verifyRefreshToken(refreshToken);
    const user    = await User.findOne({ userId: decoded.userId }).lean();

    if (!user) {
      return res.status(401).json({ error: "User not found." });
    }

    // Verify session still exists
    const session = user.sessions?.find((s) => s.sessionId === decoded.sessionId);
    if (!session || new Date(session.expiresAt) < new Date()) {
      return res.status(401).json({ error: "Session expired. Please login again.", code: "SESSION_EXPIRED" });
    }

    const newAccessToken = generateAccessToken({
      userId:        user.userId,
      _id:           user._id.toString(),
      role:          user.role,
      instituteName: user.instituteName,
      username:      user.username,
      department:    user.department || "",
      permissions:   user.permissions || [],
      sessionId:     decoded.sessionId,
    });

    // Update lastUsed on session
    await User.updateOne(
      { userId: user.userId, "sessions.sessionId": decoded.sessionId },
      { $set: { "sessions.$.lastUsed": new Date() } }
    );

    logAuditAsync("token_refresh", user.userId, user.instituteName,
      "Access token refreshed", { sessionId: decoded.sessionId, traceId: req.traceId });

    return res.json({ success: true, accessToken: newAccessToken, token: newAccessToken });
  } catch (err) {
    logger.warn("Refresh token invalid", { err: err.message, traceId: req.traceId });
    return res.status(401).json({ error: "Invalid or expired refresh token.", code: "REFRESH_INVALID" });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * POST /api/auth/logout  — Revoke current session
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/api/auth/logout", authenticateToken, async (req, res) => {
  try {
    const { sessionId, userId, instituteName } = req.user;
    const authHeader = req.headers["authorization"];
    const token      = authHeader?.split(" ")[1];

    // Revoke the access token (blocklist until natural expiry)
    if (token) {
      const exp = req.user.exp || 0;
      const ttl = Math.max(0, exp - Math.floor(Date.now() / 1000));
      revokeToken(token.slice(-32), ttl + 60); // Use last 32 chars as JTI surrogate
    }

    // Remove session from user record
    if (sessionId) {
      await User.updateOne(
        { userId },
        { $pull: { sessions: { sessionId } } }
      );
    }

    logAuditAsync("logout", userId, instituteName, "User logged out",
      { sessionId, traceId: req.traceId });

    return res.json({ success: true, message: "Logged out successfully." });
  } catch (err) {
    logger.error("Logout error", { err: err.message, traceId: req.traceId });
    return res.status(500).json({ error: "Logout failed." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * GET /api/auth/sessions  — List active sessions
 * ═══════════════════════════════════════════════════════════════════ */
router.get("/api/auth/sessions", authenticateToken, async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId })
      .select("sessions")
      .lean();

    if (!user) return res.status(404).json({ error: "User not found." });

    const now      = new Date();
    const sessions = (user.sessions || [])
      .filter((s) => new Date(s.expiresAt) > now)
      .map((s) => ({
        sessionId:  s.sessionId,
        ip:         s.ip,
        deviceInfo: s.deviceInfo,
        createdAt:  s.createdAt,
        lastUsed:   s.lastUsed,
        expiresAt:  s.expiresAt,
        isCurrent:  s.sessionId === req.user.sessionId,
      }));

    return res.json({ success: true, sessions });
  } catch (err) {
    logger.error("Get sessions error", { err: err.message });
    return res.status(500).json({ error: "Failed to fetch sessions." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * DELETE /api/auth/sessions/:sessionId  — Revoke a specific session
 * ═══════════════════════════════════════════════════════════════════ */
router.delete("/api/auth/sessions/:sessionId", authenticateToken, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { userId, instituteName } = req.user;

    await User.updateOne(
      { userId },
      { $pull: { sessions: { sessionId } } }
    );

    logAuditAsync("session_revoked", userId, instituteName,
      `Session ${sessionId} revoked`, { sessionId, traceId: req.traceId });

    return res.json({ success: true, message: "Session revoked." });
  } catch (err) {
    logger.error("Revoke session error", { err: err.message });
    return res.status(500).json({ error: "Failed to revoke session." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * POST /api/auth/change-password  — Secure password change
 * Validates old password, prevents reuse, invalidates all other sessions
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/api/auth/change-password", authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const { userId, sessionId, instituteName } = req.user;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Current password and new password are required." });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters." });
    }

    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ error: "User not found." });

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    // Prevent password reuse
    if (await user.isPasswordReused(newPassword)) {
      return res.status(400).json({
        error: "Password was recently used. Please choose a different password.",
      });
    }

    const hashedNew = await bcrypt.hash(newPassword, 12);

    // Keep last 5 password hashes
    const history = [hashedNew, ...(user.passwordHistory || [])].slice(0, 5);

    // Revoke all sessions EXCEPT current one
    const currentSessions = (user.sessions || []).filter((s) => s.sessionId === sessionId);

    user.password          = hashedNew;
    user.passwordHistory   = history;
    user.passwordChangedAt = new Date();
    user.sessions          = currentSessions; // Invalidate all other sessions
    await user.save();

    logAuditAsync("password_change", userId, instituteName,
      "Password changed — all other sessions invalidated", { traceId: req.traceId });

    return res.json({ success: true, message: "Password changed successfully. Other sessions have been logged out." });
  } catch (err) {
    logger.error("Change password error", { err: err.message });
    return res.status(500).json({ error: "Failed to change password." });
  }
});

module.exports = router;
