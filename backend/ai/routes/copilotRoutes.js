const express = require("express");
const { verifyCopilotAccess } = require("../middlewares/AIPermissions");
const { performanceMonitor } = require("../middlewares/PerformanceMonitor");
const { copilotErrorHandler } = require("../middlewares/CopilotErrorHandler");

const router = express.Router();

router.use(verifyCopilotAccess);
router.use(performanceMonitor);

// Health check endpoint for the AI module
router.get("/health", (req, res) => {
  res.json({ status: "ok", message: "AI Copilot Module is running." });
});

// TODO: Mount no routes until an approved phase defines API, auth, RBAC, and audit rules.

router.use(copilotErrorHandler);

module.exports = router;
