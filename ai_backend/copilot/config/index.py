"""
 * ai/config/index.js — Exports all AI module configuration components.
 """
# module.exports removed{
  # Phase 1 Step 2 — existing
  ...require("./AIConfig"),
  ...require("./FeatureFlags"),
  ...require("./constants"),
  ...require("./environment"),

  # Phase 1 Step 3 — new
  ...require("./ConfigValidator"),
  ...require("./EnvironmentValidator"),
