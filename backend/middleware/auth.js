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
  console.log(`[Auth API] Request URL: ${req.originalUrl}`);
  const authHeader = req.headers["authorization"];
  const token      = authHeader && authHeader.split(" ")[1];

  if (!token) {
    console.warn("[Auth API] Access denied. No token provided.");
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      console.error("[Auth API] Token verification failed:", err.message);
      // Return 401 so the frontend axios interceptor triggers auto-logout
      return res.status(401).json({ error: "Session expired. Please login again." });
    }
    
    if (user.exp) {
      const expDate = new Date(user.exp * 1000);
      console.log(`[Auth API] Token valid for '${user.username}' (expires: ${expDate.toISOString()})`);
    } else {
      console.log(`[Auth API] Token valid for '${user.username}' (no expiry)`);
    }
    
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

  console.log(`[Auth Download] Request URL: ${req.originalUrl}`);

  if (!token) {
    console.warn("[Auth Download] Access denied. No token provided.");
    return res.status(401).send("Access denied. No token provided.");
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      console.error("[Auth Download] Token verification failed:", err.message);
      return res.status(401).send("Session expired. Please login again.");
    }
    
    if (user.exp) {
      const expDate = new Date(user.exp * 1000);
      console.log(`[Auth Download] Token valid for '${user.username}' (expires: ${expDate.toISOString()})`);
    }

    req.user = user;
    next();
  });
};

module.exports = { authenticateToken, authorizeRoles, authenticateDownload, JWT_SECRET };
