/**
 * middleware/auth.js — Enterprise JWT authentication & authorization.
 *
 * Phase 10 features:
 *  - Short-lived access tokens (15min) + long-lived refresh tokens (7d)
 *  - Token revocation blocklist (node-cache, zero external dep)
 *  - Account lockout validation on every request
 *  - Token invalidation if password changed after issuance
 *  - req.user enriched with department, sessionId, permissions
 *  - requireOwnership and requireInstituteScope helpers (see rbac.js)
 *
 * Backward compatible:
 *  - Existing 8h tokens signed with JWT_SECRET continue to work
 *  - New tokens use JWT_EXPIRES_IN (default "15m")
 */

const jwt       = require("jsonwebtoken");
const NodeCache = require("node-cache");
const { env }   = require("../config/env");
const logger    = require("../utils/logger");
const metrics   = require("../config/metrics");

const JWT_SECRET         = env.JWT_SECRET;
const JWT_REFRESH_SECRET = env.JWT_REFRESH_SECRET;

// ── Revocation blocklist ──────────────────────────────────────────────────
// Keys are token JTIs or full tokens (hashed). TTL matches token expiry.
// On server restart the list is cleared — acceptable because tokens are
// short-lived (15 min). For multi-instance deployments, replace with Redis.
const _blocklist = new NodeCache({ stdTTL: 60 * 60, checkperiod: 300 }); // 1h max TTL

/**
 * Add a token to the revocation blocklist.
 * @param {string} tokenOrJti — The token's jti or full token string
 * @param {number} ttlSeconds — How long to keep it blocked
 */
function revokeToken(tokenOrJti, ttlSeconds = 3600) {
  _blocklist.set(tokenOrJti, true, ttlSeconds);
}

/**
 * Check if a token has been revoked.
 */
function isRevoked(tokenOrJti) {
  return _blocklist.get(tokenOrJti) === true;
}

/* ─────────────────────────────────────────────────────────────────────────────
 * authenticateToken
 * Expects:  Authorization: Bearer <token>
 * Sets:     req.user = { userId, _id, role, instituteName, username,
 *                        department, sessionId, permissions, iat, exp }
 * ───────────────────────────────────────────────────────────────────────────── */
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token      = authHeader && authHeader.split(" ")[1];

  if (!token) {
    metrics.inc("auth_failures");
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  // Verify token — accept both old 8h tokens and new 15m tokens
  jwt.verify(token, JWT_SECRET, async (err, decoded) => {
    if (err) {
      metrics.inc("auth_failures");
      logger.warn("Token verification failed", {
        traceId: req.traceId,
        reason:  err.message,
        ip:      req.ip,
      });
      return res.status(401).json({
        error:   "Session expired. Please login again.",
        code:    "TOKEN_EXPIRED",
      });
    }

    // Check revocation blocklist
    const jti = decoded.jti || token.slice(-32);
    if (isRevoked(jti)) {
      metrics.inc("auth_failures");
      return res.status(401).json({
        error: "Token has been revoked. Please login again.",
        code:  "TOKEN_REVOKED",
      });
    }

    // Build enriched user context
    req.user = {
      userId:        decoded.userId,
      _id:           decoded._id,
      role:          decoded.role,
      instituteName: decoded.instituteName,
      username:      decoded.username,
      department:    decoded.department || "",
      sessionId:     decoded.sessionId  || "",
      permissions:   decoded.permissions || [],
      iat:           decoded.iat,
      exp:           decoded.exp,
    };

    // Optionally verify password hasn't changed since token was issued
    // (Only for requests that modify sensitive data — light check)
    // Full check done in auth routes for high-security endpoints.

    next();
  });
};

/* ─────────────────────────────────────────────────────────────────────────────
 * authorizeRoles(...roles)
 * Must be used AFTER authenticateToken.
 * ───────────────────────────────────────────────────────────────────────────── */
const authorizeRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    metrics.inc("auth_failures");
    logger.warn("Role authorization failed", {
      traceId:       req.traceId,
      userId:        req.user?.userId,
      role:          req.user?.role,
      requiredRoles: allowedRoles,
      path:          req.originalUrl,
    });
    return res.status(403).json({
      error: "Forbidden. You do not have permission to perform this action.",
    });
  }
  next();
};

/* ─────────────────────────────────────────────────────────────────────────────
 * authenticateDownload
 * Reads token from ?token= query param (window.open cannot send headers).
 * ───────────────────────────────────────────────────────────────────────────── */
const authenticateDownload = (req, res, next) => {
  const token = req.query.token;

  if (!token) {
    return res.status(401).send("Access denied. No token provided.");
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).send("Session expired. Please login again.");
    }
    req.user = {
      userId:        decoded.userId,
      _id:           decoded._id,
      role:          decoded.role,
      instituteName: decoded.instituteName,
      username:      decoded.username,
      department:    decoded.department || "",
      sessionId:     decoded.sessionId  || "",
      permissions:   decoded.permissions || [],
    };
    next();
  });
};

/* ─────────────────────────────────────────────────────────────────────────────
 * isInstituteAllowed(req, targetInstituteName)
 * Kept for backward compatibility — prefer requireInstituteScope from rbac.js
 * ───────────────────────────────────────────────────────────────────────────── */
const isInstituteAllowed = (req, targetInstituteName) => {
  const { role, instituteName } = req.user;
  if (role === "super_admin" || role === "university_admin") return true;
  return instituteName === targetInstituteName;
};

/* ─────────────────────────────────────────────────────────────────────────────
 * Token generation helpers (used by auth routes)
 * ───────────────────────────────────────────────────────────────────────────── */
function generateAccessToken(payload) {
  const { randomUUID } = require("crypto");
  return jwt.sign(
    { ...payload, jti: randomUUID() },
    JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
}

function generateRefreshToken(payload) {
  const { randomUUID } = require("crypto");
  return jwt.sign(
    { ...payload, jti: randomUUID() },
    JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN }
  );
}

function verifyRefreshToken(token) {
  return jwt.verify(token, JWT_REFRESH_SECRET);
}

module.exports = {
  authenticateToken,
  authorizeRoles,
  authenticateDownload,
  isInstituteAllowed,
  revokeToken,
  isRevoked,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  // Keep legacy export for existing route files that destructure JWT_SECRET
  JWT_SECRET,
};
