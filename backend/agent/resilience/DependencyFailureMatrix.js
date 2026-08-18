/**
 * agent/resilience/DependencyFailureMatrix.js — Graceful degradation table.
 *
 * Step 12: Dependency failure matrix.
 *
 * Documents how the system behaves when each dependency fails, and
 * provides the `handleDependencyFailure()` helper for degraded-mode responses.
 *
 * MATRIX:
 * ┌──────────────────────┬──────────────────────────────────────────────────┐
 * │ Dependency           │ Expected Behavior                                │
 * ├──────────────────────┼──────────────────────────────────────────────────┤
 * │ Primary AI Provider  │ Try fallback chain → if all fail: return         │
 * │                      │ AI_SERVICE_UNAVAILABLE (graceful error)          │
 * │ RAG                  │ Continue without knowledge context; note in      │
 * │                      │ response that knowledge-grounding unavailable    │
 * │ Memory               │ Continue without personalization; current task   │
 * │                      │ completes without memory recall                  │
 * │ Artifact Storage     │ Fail only the artifact stage; do not claim       │
 * │                      │ file is ready; report ARTIFACT_STORAGE_FAILURE   │
 * │ MongoDB (agent)      │ Agent tasks queue fails; existing routes still   │
 * │                      │ work if connection recovers                      │
 * │ Python AI Engine     │ Fallback to GroqDirectProvider for simple tasks; │
 * │                      │ complex tasks degrade to partial response        │
 * │ Queue/Worker         │ New tasks rejected; existing tasks complete or   │
 * │                      │ recover via LeaseManager after timeout           │
 * │ Notification Service │ Task result available via poll; notification     │
 * │                      │ marked failed but does not block task completion │
 * │ SSE Emitter          │ Client falls back to polling; task still runs    │
 * │ Audit Log            │ Log failure recorded; action proceeds but marked │
 * │                      │ NOT_AUDITED (alertable)                          │
 * └──────────────────────┴──────────────────────────────────────────────────┘
 */

"use strict";

const logger = require("../../utils/logger");

// ── Dependency identifiers ─────────────────────────────────────────────────
const DEPENDENCY = Object.freeze({
  AI_PROVIDER:    "ai_provider",
  RAG:            "rag",
  MEMORY:         "memory",
  ARTIFACT:       "artifact_storage",
  MONGODB:        "mongodb",
  PYTHON_ENGINE:  "python_engine",
  QUEUE:          "queue",
  NOTIFICATION:   "notification_service",
  SSE:            "sse_emitter",
  AUDIT_LOG:      "audit_log",
});

// ── Degradation behaviors ──────────────────────────────────────────────────
const DEGRADATION_BEHAVIOR = Object.freeze({
  [DEPENDENCY.AI_PROVIDER]: {
    critical:     true,
    degraded_mode:"Try fallback chain. If all providers fail: return AI_SERVICE_UNAVAILABLE.",
    user_message: "AI service is temporarily unavailable. Please try again in a few minutes.",
    code:         "AI_SERVICE_UNAVAILABLE",
  },
  [DEPENDENCY.RAG]: {
    critical:     false,
    degraded_mode:"Continue without knowledge context. Note grounding unavailable in response.",
    user_message: null, // Transparent to user — just fewer citations
    code:         "RAG_UNAVAILABLE",
  },
  [DEPENDENCY.MEMORY]: {
    critical:     false,
    degraded_mode:"Continue without personalization. Current task completes without memory recall.",
    user_message: null, // Transparent to user
    code:         "MEMORY_UNAVAILABLE",
  },
  [DEPENDENCY.ARTIFACT]: {
    critical:     false,
    degraded_mode:"Fail only the artifact stage. Do not claim file is ready. Report failure clearly.",
    user_message: "File generation failed due to storage issues. Please retry.",
    code:         "ARTIFACT_STORAGE_FAILURE",
  },
  [DEPENDENCY.MONGODB]: {
    critical:     true,
    degraded_mode:"Agent tasks and AI-dependent routes return 503. Non-AI routes may recover.",
    user_message: "Service temporarily unavailable. Please retry.",
    code:         "DATABASE_UNAVAILABLE",
  },
  [DEPENDENCY.PYTHON_ENGINE]: {
    critical:     false,
    degraded_mode:"Use GroqDirectProvider for simple tasks. Complex tasks return partial response.",
    user_message: "Some AI features may be limited right now.",
    code:         "AI_ENGINE_DEGRADED",
  },
  [DEPENDENCY.QUEUE]: {
    critical:     false,
    degraded_mode:"New background tasks rejected. Existing tasks recover via lease timeout.",
    user_message: "Background task system is temporarily unavailable. Please try again later.",
    code:         "QUEUE_UNAVAILABLE",
  },
  [DEPENDENCY.NOTIFICATION]: {
    critical:     false,
    degraded_mode:"Task result available via poll. Notification marked failed — does not block task.",
    user_message: null,
    code:         "NOTIFICATION_FAILED",
  },
  [DEPENDENCY.SSE]: {
    critical:     false,
    degraded_mode:"Client falls back to polling. Task continues normally.",
    user_message: null,
    code:         "SSE_UNAVAILABLE",
  },
  [DEPENDENCY.AUDIT_LOG]: {
    critical:     false,
    degraded_mode:"Action proceeds but is marked NOT_AUDITED. Alert monitoring.",
    user_message: null,
    code:         "AUDIT_LOG_FAILURE",
  },
});

// ── DependencyFailureMatrix ───────────────────────────────────────────────
class DependencyFailureMatrix {
  /**
   * Get the degradation behavior for a specific dependency failure.
   *
   * @param {string} dependency  — DEPENDENCY constant
   * @returns {object}           — { critical, degraded_mode, user_message, code }
   */
  static getBehavior(dependency) {
    const behavior = DEGRADATION_BEHAVIOR[dependency];
    if (!behavior) {
      return {
        critical:     false,
        degraded_mode:"Unknown dependency — log and continue.",
        user_message: null,
        code:         "UNKNOWN_DEPENDENCY_FAILURE",
      };
    }
    return behavior;
  }

  /**
   * Handle a dependency failure with structured logging and behavior lookup.
   *
   * @param {string} dependency   — DEPENDENCY constant
   * @param {Error}  error        — The underlying error
   * @param {object} context      — { taskId, userId, requestId }
   * @returns {{ code, userMessage, isCritical, shouldAbort }}
   */
  static handle(dependency, error, context = {}) {
    const behavior = DependencyFailureMatrix.getBehavior(dependency);

    logger.warn(`[DependencyFailureMatrix] Dependency failure: ${dependency}`, {
      dependency,
      code:        behavior.code,
      critical:    behavior.critical,
      error:       error?.message,
      taskId:      context.taskId,
      userId:      context.userId,
      requestId:   context.requestId,
      degradedMode: behavior.degraded_mode,
    });

    return {
      code:         behavior.code,
      userMessage:  behavior.user_message,
      isCritical:   behavior.critical,
      shouldAbort:  behavior.critical,
      degradedMode: behavior.degraded_mode,
    };
  }

  /**
   * Get full matrix for documentation/health dashboard.
   * @returns {object}
   */
  static getMatrix() {
    return DEGRADATION_BEHAVIOR;
  }

  /**
   * Check if a dependency is critical (system cannot serve without it).
   * @param {string} dependency
   * @returns {boolean}
   */
  static isCritical(dependency) {
    return DEGRADATION_BEHAVIOR[dependency]?.critical === true;
  }
}

module.exports = { DependencyFailureMatrix, DEPENDENCY };
