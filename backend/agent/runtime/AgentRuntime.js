/**
 * agent/runtime/AgentRuntime.js — Main Agent Runtime Entry Point
 *
 * This is the SINGLE entry point used by routes/chat.js.
 *
 * AgentRuntime.handleRequest(req) does:
 *   1. Build AgentContext from req (with identity + capabilities)
 *   2. Create AgentEventEmitter for this request
 *   3. Check permission to access the agent runtime at all
 *   4. Run the supervisor agent
 *   5. Store trace for diagnostics
 *   6. Return AgentResult (which route converts to backward-compat HTTP response)
 *
 * CRITICAL: This function NEVER throws.
 *   All errors are caught and returned as AgentResult.failure().
 *   The HTTP route always gets a response it can send to the frontend.
 */

"use strict";

const { AgentContext }       = require("./AgentContext");
const { AgentEventEmitter }  = require("./AgentEvent");
const { AgentResult }        = require("./AgentResult");
const { supervisorAgent }    = require("../orchestrator/AgentOrchestrator");
const { PermissionResolver } = require("../permissions/PermissionResolver");
const { AgentTracer }        = require("../observability/AgentTracer");
const { agentLogger }        = require("../observability/AgentLogger");
const { AgentErrors }        = require("../errors/AgentErrors");

// Validate environment on startup
const AGENT_ENABLED = process.env.AGENT_ENABLE !== "false"; // default: enabled

class AgentRuntime {
  /**
   * Handle a single agent request.
   *
   * @param {object} req — Express request (must have req.user set by authenticateToken)
   * @returns {Promise<AgentResult>}   — NEVER throws
   */
  static async handleRequest(req) {
    const startTime = Date.now();
    let context     = null;
    let emitter     = null;

    try {
      // ── Guard: Runtime enabled ────────────────────────────────────────────
      if (!AGENT_ENABLED) {
        return AgentResult.failure(
          AgentErrors.codes.INTERNAL_AGENT_ERROR,
          "AI Agent is currently disabled."
        );
      }

      // ── 1. Build context from request ─────────────────────────────────────
      context = AgentContext.fromRequest(req);
      emitter = new AgentEventEmitter();

      agentLogger.requestStart(context);

      // ── 2. Verify authentication (belt-and-suspenders over middleware) ─────
      if (!context.user?.id) {
        return AgentResult.fromAgentError(
          AgentErrors.authRequired("User ID missing from context"),
          { requestId: context?.requestId }
        );
      }

      // ── 3. Build permission resolver ──────────────────────────────────────
      // This is the server-side authority on what this user can do.
      // The supervisor agent and all tools check this before executing anything.
      const permissions = PermissionResolver.fromUser(req.user);

      // Attach to context for use downstream
      // (AgentContext.capabilities is the simplified derived form;
      //  PermissionResolver is the authoritative server-side checker)
      context._permissionResolver = permissions;

      // ── 4. Run supervisor agent ───────────────────────────────────────────
      const result = await supervisorAgent.run(context, emitter);

      // ── 5. Update result with final timing ────────────────────────────────
      result.metrics.durationMs = Date.now() - startTime;
      result.conversationId     = result.conversationId || context.conversationId;

      // ── 6. Store trace for diagnostics ────────────────────────────────────
      if (process.env.NODE_ENV !== "production" || process.env.AGENT_TRACE_ENABLED === "true") {
        AgentTracer.store(context.requestId, {
          sessionId:      context.sessionId,
          conversationId: result.conversationId,
          userId:         context.user.id,
          role:           context.user.role,
          intent:         context.task?.intent?.intent,
          complexity:     context.task?.intent?.complexity,
          provider:       result.metrics.provider,
          model:          result.metrics.model,
          durationMs:     result.metrics.durationMs,
          status:         result.status,
          events:         emitter.getLog(),
        });
      }

      agentLogger.requestComplete(context, result, result.metrics.durationMs);

      return result;

    } catch (err) {
      // ── Emergency catch — this should never trigger in normal operation ───
      const durationMs = Date.now() - startTime;
      const agentErr   = AgentErrors.wrap(err);

      agentLogger.error("AgentRuntime emergency catch", agentErr, {
        requestId:  context?.requestId,
        userId:     context?.user?.id,
        durationMs,
      });

      return AgentResult.fromAgentError(agentErr, {
        requestId:  context?.requestId,
        metrics:    { durationMs },
        eventLog:   emitter?.getLog() || [],
      });
    }
  }

  /**
   * Get runtime status (for health check endpoints).
   */
  static getStatus() {
    return {
      enabled:     AGENT_ENABLED,
      version:     "1.0.0",
      environment: process.env.NODE_ENV || "development",
    };
  }
}

module.exports = { AgentRuntime };
