/**
 * middleware/auth.js — JWT authentication and role-based authorisation.
 *
 * authenticateToken    — verifies Bearer JWT; attaches { userId, role } to req.user
 * authorizeRoles       — factory that restricts a route to specific roles
 * authenticateDownload — reads token from ?token= query param (for window.open downloads)
 */

const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "AcademicPortal_SuperSecretKey_2026!";

/* ─────────────────────────────────────────────────────────────────────────────
 * authenticateToken
 * Expects:  Authorization: Bearer <token>
 * Sets:     req.user = { userId, role }
 * ───────────────────────────────────────────────────────────────────────────── */
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token      = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({ error: "Session expired. Please login again." });
    }
    // decoded contains { userId, _id, role, iat, exp }
    // _id is the MongoDB ObjectId string added at login time (backend/routes/auth.js)
    req.user = { userId: decoded.userId, _id: decoded._id, role: decoded.role, instituteName: decoded.instituteName, username: decoded.username };
    next();
  });
};

/* ─────────────────────────────────────────────────────────────────────────────
 * authorizeRoles(...roles)
 * Must be used AFTER authenticateToken.
 * ───────────────────────────────────────────────────────────────────────────── */
const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Forbidden. You do not have permission to perform this action."
      });
    }
    next();
  };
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
    req.user = { userId: decoded.userId, _id: decoded._id, role: decoded.role, instituteName: decoded.instituteName, username: decoded.username };
    next();
  });
};

/* ─────────────────────────────────────────────────────────────────────────────
 * isInstituteAllowed(req, targetInstituteName)
 *
 * Returns true if the calling user is permitted to access data that belongs
 * to `targetInstituteName`.
 *
 * Rules:
 *   - super_admin     → always allowed (cross-institute)
 *   - university_admin → always allowed (cross-institute)
 *   - institute_admin  → only allowed when their instituteName matches
 *   - all other roles  → allowed (they access their own data only; this
 *                         helper is not typically called for non-admin roles)
 * ───────────────────────────────────────────────────────────────────────────── */
const isInstituteAllowed = (req, targetInstituteName) => {
  const { role, instituteName } = req.user;
  if (role === "super_admin" || role === "university_admin") return true;
  return instituteName === targetInstituteName;
};

module.exports = { authenticateToken, authorizeRoles, authenticateDownload, JWT_SECRET, isInstituteAllowed };
