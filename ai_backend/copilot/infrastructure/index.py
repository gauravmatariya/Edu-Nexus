"""
 * ai/infrastructure/index.js — Exports all AI module infrastructure components.
 """
# module.exports removed{
  # Phase 1 Step 2 — existing
  ...require("./RequestQueue"),
  ...require("./ResponsePipeline"),

  # Phase 1 Step 3 — new interface placeholders
  ...require("./CacheLayerInterface"),
  ...require("./StorageAdapter"),
  ...require("./ProviderAdapter"),
  ...require("./ConversationStorage"),
