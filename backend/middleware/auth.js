/**
 * middleware/auth.js — JWT authentication and role-based authorisation.
 *
 * authenticateToken  — verifies the Bearer JWT in the Authorization header.
 * authorizeRoles     — factory that restricts a route to specific roles.
 * authenticateDownload — reads the token from a query param (for window.open downloads).
 */

const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "AcademicPortal_SuperSecretKey_2026!";

/**
 * Middleware: verify Authorization: Bearer <token>.
 * Attaches decoded payload as req.user = { userId, username, role }.
 */
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token      = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid or expired token." });
    req.user = user;
    next();
  });
};

/**
 * Middleware factory: restrict a route to certain roles.
 * @param {...string} allowedRoles
 */
const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Forbidden. You do not have permission to perform this action.",
      });
    }
    next();
  };
};

/**
 * Middleware: read JWT from ?token= query param.
 * Used by export download endpoints because window.open() cannot send headers.
 */
const authenticateDownload = (req, res, next) => {
  const token = req.query.token;

  if (!token) {
    return res.status(401).send("Access denied. No token provided.");
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).send("Invalid token.");
    req.user = user;
    next();
  });
};

module.exports = { authenticateToken, authorizeRoles, authenticateDownload, JWT_SECRET };
