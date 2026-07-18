"""
 * ai/index.js — AI NAAC Copilot Module Entry Point.
 *
 * This module is intentionally NOT imported by server.js.
 * It is isolated infrastructure only — no routes are mounted.
 *
 * Import this file only when:
 *  1. An approved phase authorizes mounting the AI routes, OR
 *  2. Running diagnostics or health checks internally.
 """
# module.exports removed{
  config:         require("./config"),
  core:           require("./core"),
  controllers:    require("./controllers"),
  infrastructure: require("./infrastructure"),
  routes:         require("./routes"),
  services:       require("./services"),
  types:          require("./types"),
  utils:          require("./utils"),
  manifest:       require("./MANIFEST"),
