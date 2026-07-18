"""
 * ai/utils/index.js — Exports all AI module utilities.
 """
# module.exports removed{
  # Phase 1 Step 2 — existing
  ...require("./AICopilotLogger"),
  ...require("./sharedUtils"),

  # Phase 1 Step 3 — new
  ...require("./MetricsCollector"),
  ...require("./HealthCollector"),
  ...require("./Diagnostics"),
