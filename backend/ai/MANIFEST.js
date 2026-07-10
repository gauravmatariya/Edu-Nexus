/**
 * ai/MANIFEST.js
 *
 * AI NAAC Copilot — Module Manifest (Internal Documentation).
 *
 * Machine-readable registry of all components in the AI module.
 * Used by:
 *  - CI validation scripts (confirm all declared files exist)
 *  - Diagnostics snapshots (for support and debugging)
 *  - Future code generation tools
 *
 * This file is the single source of truth for "what exists in this module
 * and what is each component's responsibility".
 *
 * DO NOT import this file in production hot paths — it is informational only.
 */

"use strict";

const { AI_MODULE_VERSION } = require("./core/VersionManager");

/**
 * @typedef {Object} ComponentEntry
 * @property {string}   id           Unique component identifier
 * @property {string}   path         Relative path from ai/ directory
 * @property {string}   category     "core" | "config" | "infrastructure" | "middleware" | "service" | "util" | "type" | "route"
 * @property {string}   status       "implemented" | "placeholder" | "stub"
 * @property {string}   description  One-line description
 * @property {string}   phase        Delivery phase when it was added
 */

/** @type {ComponentEntry[]} */
const COMPONENT_REGISTRY = [
  // ── Core ─────────────────────────────────────────────────────────────────
  {
    id: "lifecycle-manager",
    path: "core/LifecycleManager.js",
    category: "core",
    status: "implemented",
    description: "State machine for AI module init/shutdown lifecycle (IDLE→READY→STOPPED)",
    phase: "phase-1-step-3",
  },
  {
    id: "event-system",
    path: "core/EventSystem.js",
    category: "core",
    status: "implemented",
    description: "Internal event bus extending Node EventEmitter with structured logging",
    phase: "phase-1-step-2",
  },
  {
    id: "service-locator",
    path: "core/ServiceLocator.js",
    category: "core",
    status: "implemented",
    description: "Service registry for resolving named singleton instances",
    phase: "phase-1-step-2",
  },
  {
    id: "configuration-manager",
    path: "core/ConfigurationManager.js",
    category: "core",
    status: "implemented",
    description: "Centralized read-only access to AI config, flags, and environment",
    phase: "phase-1-step-2",
  },
  {
    id: "module-registration",
    path: "core/ModuleRegistration.js",
    category: "core",
    status: "implemented",
    description: "Bootstrapper that registers core services into the ServiceLocator",
    phase: "phase-1-step-2",
  },
  {
    id: "plugin-architecture",
    path: "core/PluginArchitecture.js",
    category: "core",
    status: "implemented",
    description: "Base class for AI plugins with initialize() and execute() contracts",
    phase: "phase-1-step-2",
  },
  {
    id: "extension-registry",
    path: "core/ExtensionRegistry.js",
    category: "core",
    status: "implemented",
    description: "Registry for AI plugins/extensions with init orchestration",
    phase: "phase-1-step-2",
  },
  {
    id: "dependency-registry",
    path: "core/DependencyRegistry.js",
    category: "core",
    status: "implemented",
    description: "Tracks inter-module dependencies; detects cycles; computes init order",
    phase: "phase-1-step-3",
  },
  {
    id: "capability-registry",
    path: "core/CapabilityRegistry.js",
    category: "core",
    status: "implemented",
    description: "Directory of AI capabilities with enabled state and provider info",
    phase: "phase-1-step-3",
  },
  {
    id: "feature-discovery",
    path: "core/FeatureDiscovery.js",
    category: "core",
    status: "implemented",
    description: "Reads FeatureFlags at runtime to populate CapabilityRegistry",
    phase: "phase-1-step-3",
  },
  {
    id: "version-manager",
    path: "core/VersionManager.js",
    category: "core",
    status: "implemented",
    description: "Tracks infrastructure semver, API contract version, and Node compatibility",
    phase: "phase-1-step-3",
  },
  {
    id: "shutdown-handler",
    path: "core/ShutdownHandler.js",
    category: "core",
    status: "implemented",
    description: "Graceful SIGTERM/SIGINT handler for AI module resources only",
    phase: "phase-1-step-3",
  },

  // ── Config ────────────────────────────────────────────────────────────────
  {
    id: "ai-config",
    path: "config/AIConfig.js",
    category: "config",
    status: "implemented",
    description: "Frozen AI module configuration object",
    phase: "phase-1-step-2",
  },
  {
    id: "feature-flags",
    path: "config/FeatureFlags.js",
    category: "config",
    status: "implemented",
    description: "Feature flag constants (all false until AI phase is approved)",
    phase: "phase-1-step-2",
  },
  {
    id: "constants",
    path: "config/constants.js",
    category: "config",
    status: "implemented",
    description: "Module-level constants: event names, lifecycle states, NAAC keys",
    phase: "phase-1-step-2",
  },
  {
    id: "environment",
    path: "config/environment.js",
    category: "config",
    status: "implemented",
    description: "Environment variable key names and placeholder defaults",
    phase: "phase-1-step-2",
  },
  {
    id: "config-validator",
    path: "config/ConfigValidator.js",
    category: "config",
    status: "implemented",
    description: "Schema-based validation of AIConfig before module initialization",
    phase: "phase-1-step-3",
  },
  {
    id: "environment-validator",
    path: "config/EnvironmentValidator.js",
    category: "config",
    status: "implemented",
    description: "Validates AI env vars at startup without exposing their values",
    phase: "phase-1-step-3",
  },

  // ── Infrastructure ────────────────────────────────────────────────────────
  {
    id: "request-queue",
    path: "infrastructure/RequestQueue.js",
    category: "infrastructure",
    status: "implemented",
    description: "Async FIFO queue for serializing AI provider requests",
    phase: "phase-1-step-2",
  },
  {
    id: "response-pipeline",
    path: "infrastructure/ResponsePipeline.js",
    category: "infrastructure",
    status: "implemented",
    description: "Middleware chain for post-processing AI provider responses",
    phase: "phase-1-step-2",
  },
  {
    id: "cache-layer-interface",
    path: "infrastructure/CacheLayerInterface.js",
    category: "infrastructure",
    status: "placeholder",
    description: "Abstract contract for AI cache backends (Redis, in-memory, etc.)",
    phase: "phase-1-step-3",
  },
  {
    id: "storage-adapter",
    path: "infrastructure/StorageAdapter.js",
    category: "infrastructure",
    status: "placeholder",
    description: "Abstract contract for AI artifact storage backends",
    phase: "phase-1-step-3",
  },
  {
    id: "provider-adapter",
    path: "infrastructure/ProviderAdapter.js",
    category: "infrastructure",
    status: "placeholder",
    description: "Abstract contract for AI provider integrations (Gemini, OpenAI, etc.)",
    phase: "phase-1-step-3",
  },
  {
    id: "conversation-storage",
    path: "infrastructure/ConversationStorage.js",
    category: "infrastructure",
    status: "placeholder",
    description: "Abstract contract for durable conversation persistence",
    phase: "phase-1-step-3",
  },

  // ── Middlewares ───────────────────────────────────────────────────────────
  {
    id: "ai-permissions",
    path: "middlewares/AIPermissions.js",
    category: "middleware",
    status: "implemented",
    description: "Checks AI module is enabled before allowing access to AI routes",
    phase: "phase-1-step-2",
  },
  {
    id: "error-handler",
    path: "middlewares/CopilotErrorHandler.js",
    category: "middleware",
    status: "implemented",
    description: "Express error handler for AI routes — sanitizes errors before response",
    phase: "phase-1-step-2",
  },
  {
    id: "performance-monitor",
    path: "middlewares/PerformanceMonitor.js",
    category: "middleware",
    status: "implemented",
    description: "Per-request latency logging middleware for AI routes",
    phase: "phase-1-step-2",
  },
  {
    id: "request-validator",
    path: "middlewares/RequestValidator.js",
    category: "middleware",
    status: "implemented",
    description: "Validates AI request shape, message length, and payload size",
    phase: "phase-1-step-3",
  },
  {
    id: "response-validator",
    path: "middlewares/ResponseValidator.js",
    category: "middleware",
    status: "implemented",
    description: "Strips internal fields from AI responses; validates required shape",
    phase: "phase-1-step-3",
  },

  // ── Services (stubs — contracts defined, AI not yet wired) ────────────────
  {
    id: "chat-service",
    path: "services/ChatService.js",
    category: "service",
    status: "stub",
    description: "Chat orchestration service — interface defined, implementation pending",
    phase: "phase-2",
  },
  {
    id: "context-service",
    path: "services/ContextService.js",
    category: "service",
    status: "implemented",
    description: "In-memory session context store",
    phase: "phase-1-step-2",
  },
  {
    id: "conversation-state-manager",
    path: "services/ConversationStateManager.js",
    category: "service",
    status: "implemented",
    description: "In-memory message history for active sessions",
    phase: "phase-1-step-2",
  },
  {
    id: "session-manager",
    path: "services/SessionManager.js",
    category: "service",
    status: "implemented",
    description: "Creates and manages ephemeral AI session objects",
    phase: "phase-1-step-2",
  },
  {
    id: "prompt-builder",
    path: "services/PromptBuilder.js",
    category: "service",
    status: "stub",
    description: "Prompt template assembly — interface defined, implementation pending",
    phase: "phase-2",
  },
  {
    id: "embedding-service",
    path: "services/EmbeddingService.js",
    category: "service",
    status: "stub",
    description: "Vector embedding creation — interface defined, implementation pending",
    phase: "phase-3",
  },
  {
    id: "document-analyzer",
    path: "services/DocumentAnalyzer.js",
    category: "service",
    status: "stub",
    description: "NAAC document analysis — interface defined, implementation pending",
    phase: "phase-2",
  },
  {
    id: "recommendation-service",
    path: "services/RecommendationService.js",
    category: "service",
    status: "stub",
    description: "NAAC improvement recommendations — implementation pending",
    phase: "phase-2",
  },

  // ── Utils ─────────────────────────────────────────────────────────────────
  {
    id: "logger",
    path: "utils/AICopilotLogger.js",
    category: "util",
    status: "implemented",
    description: "Structured AI event logger with configurable sink",
    phase: "phase-1-step-2",
  },
  {
    id: "shared-utils",
    path: "utils/sharedUtils.js",
    category: "util",
    status: "implemented",
    description: "generateSessionId, sanitizeInput utilities",
    phase: "phase-1-step-2",
  },
  {
    id: "metrics-collector",
    path: "utils/MetricsCollector.js",
    category: "util",
    status: "implemented",
    description: "In-memory ring buffer for latency, counters, and error tracking",
    phase: "phase-1-step-3",
  },
  {
    id: "health-collector",
    path: "utils/HealthCollector.js",
    category: "util",
    status: "implemented",
    description: "Aggregates health checks from all AI components",
    phase: "phase-1-step-3",
  },
  {
    id: "diagnostics",
    path: "utils/Diagnostics.js",
    category: "util",
    status: "implemented",
    description: "Full module diagnostic snapshot (sanitized for safety)",
    phase: "phase-1-step-3",
  },

  // ── Types ─────────────────────────────────────────────────────────────────
  {
    id: "copilot-types",
    path: "types/copilotTypes.js",
    category: "type",
    status: "implemented",
    description: "JSDoc type definitions for ChatMessage, AIResponse, NAACSection, etc.",
    phase: "phase-1-step-2",
  },

  // ── Routes ────────────────────────────────────────────────────────────────
  {
    id: "copilot-routes",
    path: "routes/copilotRoutes.js",
    category: "route",
    status: "implemented",
    description: "Express router for AI Copilot — not yet mounted in server.js",
    phase: "phase-1-step-2",
  },
];

const AI_MODULE_MANIFEST = Object.freeze({
  version:    AI_MODULE_VERSION.infrastructure,
  phase:      AI_MODULE_VERSION.phase,
  components: COMPONENT_REGISTRY,
  summary: {
    total:          COMPONENT_REGISTRY.length,
    implemented:    COMPONENT_REGISTRY.filter(c => c.status === "implemented").length,
    placeholder:    COMPONENT_REGISTRY.filter(c => c.status === "placeholder").length,
    stub:           COMPONENT_REGISTRY.filter(c => c.status === "stub").length,
  },
});

module.exports = { AI_MODULE_MANIFEST, COMPONENT_REGISTRY };
