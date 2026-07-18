"""
 * ai/middlewares/index.js — Exports all AI module middlewares.
 """
# module.exports removed{
  # Phase 1 Step 2 — existing
  ...require("./AIPermissions"),
  ...require("./CopilotErrorHandler"),
  ...require("./PerformanceMonitor"),

  # Phase 1 Step 3 — new
  ...require("./RequestValidator"),
  ...require("./ResponseValidator"),
