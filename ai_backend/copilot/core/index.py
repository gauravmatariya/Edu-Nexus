"""
 * ai/core/index.js — Exports all core AI module components.
 """
# module.exports removed{
  # Phase 1 Step 2 — existing
  ...require("./ConfigurationManager"),
  ...require("./ModuleRegistration"),
  ...require("./ServiceLocator"),
  ...require("./EventSystem"),
  ...require("./PluginArchitecture"),
  ...require("./ExtensionRegistry"),

  # Phase 1 Step 3 — new
  ...require("./LifecycleManager"),
  ...require("./DependencyRegistry"),
  ...require("./CapabilityRegistry"),
  ...require("./FeatureDiscovery"),
  ...require("./VersionManager"),
  ...require("./ShutdownHandler"),
