/**
 * agent/orchestrator/AgentOrchestrator.js — Supervisor Agent
 *
 * Step 2 updates:
 *   - Uses ContextEnricher to fill user.name and academicYear from DB cache
 *   - Uses ContextConflictDetector to detect ambiguous user requests
 *   - Uses SystemPromptBuilder for context-aware, structured system prompts
 *   - Structured logging of userId, role, page, module on every request
 */

"use strict";

const { AgentResult }         = require("../runtime/AgentResult");
const { AgentSession, TASK_STATES } = require("../runtime/AgentSession");
const { AGENT_EVENTS }        = require("../runtime/AgentEvent");
const { TaskPlanner }         = require("../planner/TaskPlanner");
const { IntentClassifier, INTENTS, COMPLEXITY } = require("../intent/IntentClassifier");
const { ProviderRouter }      = require("../providers/ProviderRouter");
const { ConversationMemory }  = require("../memory/ConversationMemory");
const { globalAgentRegistry } = require("../registry/AgentRegistry");
const { agentLogger }         = require("../observability/AgentLogger");
const { AgentErrors }         = require("../errors/AgentErrors");

// Step 2: Personal context layer
const { ContextEnricher }         = require("../context/ContextEnricher");
const { ContextConflictDetector } = require("../context/ContextConflictDetector");
const { SystemPromptBuilder }     = require("../context/SystemPromptBuilder");

class AgentOrchestrator {
  /**
   * Run the full agent pipeline for a single request.
   *
   * @param {AgentContext}      context  — Resolved context (user, task, location)
   * @param {AgentEventEmitter} emitter  — Event emitter for this request
   * @returns {Promise<AgentResult>}
   */
  async run(context, emitter) {
    const session = new AgentSession(context.requestId, context.conversationId);

    try {
      // ── Step 1: Transition to UNDERSTANDING ─────────────────────────────
      session.transition(TASK_STATES.UNDERSTANDING);
      emitter.emit(AGENT_EVENTS.RUN_STARTED, { requestId: context.requestId });

      // ── Step 2 (NEW): Context enrichment ─────────────────────────────────
      // Non-blocking — fills user.name and location.academicYear from cached DB reads
      const enrichedContext = await ContextEnricher.enrich(context);

      // Log the full structured context on every request (no secrets)
      agentLogger.info("[Step2] Agent context resolved", {
        ...enrichedContext.toLogSafe?.() || {},
        contextSummary: SystemPromptBuilder.buildSummaryLine(enrichedContext),
      });

      emitter.emit(AGENT_EVENTS.CONTEXT_RESOLVED, {
        requestId:    enrichedContext.requestId,
        userId:       enrichedContext.user?.id,
        role:         enrichedContext.user?.role,
        instituteId:  enrichedContext.user?.instituteId,
        page:         enrichedContext.location?.page,
        moduleId:     enrichedContext.location?.moduleId,
        academicYear: enrichedContext.location?.academicYear,
      });

      // ── Step 3: Load conversation memory ─────────────────────────────────
      let conversationSession;
      let conversationId = enrichedContext.conversationId;

      try {
        const memResult = await ConversationMemory.load(
          conversationId,
          {
            id:          enrichedContext.user.id,
            role:        enrichedContext.user.role,
            instituteId: enrichedContext.user.instituteId,
          }
        );
        conversationSession = memResult.session;
        conversationId      = memResult.conversationId;

        const recentMessages = conversationSession.getRecentMessages();
        enrichedContext.withConversation(recentMessages, conversationSession.summary);

        emitter.emit(AGENT_EVENTS.MEMORY_LOADED, {
          conversationId,
          messageCount: recentMessages.length,
        });
      } catch (memErr) {
        // Non-fatal — continue without history if memory fails
        agentLogger.warn("Memory load failed, continuing without history", {
          requestId: enrichedContext.requestId,
          error: memErr.message,
        });
      }

      session.incrementStep();

      // ── Step 4: Context conflict detection (NEW) ─────────────────────────
      const conflict = ContextConflictDetector.check(
        enrichedContext,
        enrichedContext.task?.userPrompt
      );

      if (conflict.hasConflict && conflict.severity === "high") {
        // High-severity conflicts → return clarification immediately (no LLM call)
        const clarification = ContextConflictDetector.buildClarificationPrompt(conflict);
        return AgentResult.success(clarification, {
          requestId:      enrichedContext.requestId,
          conversationId: conversationId,
          meta: { type: "clarification", conflict: conflict.conflictType },
          eventLog: emitter.getLog(),
        });
      }

      // Low/medium conflicts: pass as a hint to the LLM
      enrichedContext._conflictHint = conflict.hasConflict ? conflict.suggestion : null;

      session.incrementStep();

      // ── Step 5: Classify intent ───────────────────────────────────────────
      const intentResult = await IntentClassifier.classify(
        enrichedContext.task.userPrompt,
        enrichedContext
      );
      enrichedContext.withIntent(intentResult);

      emitter.emit(AGENT_EVENTS.INTENT_DETECTED, {
        intent:     intentResult.intent,
        complexity: intentResult.complexity,
        confidence: intentResult.confidence,
        page:       enrichedContext.location?.page,
      });

      session.incrementStep();

      // ── Step 6: Plan (or skip for SIMPLE requests) ────────────────────────
      let plan = null;

      if (TaskPlanner.isSimpleDirect(intentResult)) {
        emitter.emit(AGENT_EVENTS.PLAN_SKIPPED, { reason: "SIMPLE_DIRECT" });
      } else {
        session.transition(TASK_STATES.PLANNING);
        plan = TaskPlanner.createPlan(intentResult, enrichedContext);
        emitter.emit(AGENT_EVENTS.PLAN_CREATED, {
          planId:    plan.planId,
          steps:     plan.steps.length,
          goal:      plan.goal,
          complexity: plan.complexity,
        });
        session.incrementStep();
      }

      // ── Step 7: Check for specialized agent ──────────────────────────────
      const specializedAgent = globalAgentRegistry.findForIntent(intentResult.intent);

      // ── Step 8: Execute ───────────────────────────────────────────────────
      session.transition(TASK_STATES.EXECUTING);
      emitter.emit(AGENT_EVENTS.TASK_STARTED, { intent: intentResult.intent });

      let providerResult;

      if (specializedAgent) {
        throw AgentErrors.internal("Specialized agent delegation not yet implemented");
      } else {
        providerResult = await this._executeViaProvider(
          enrichedContext,
          intentResult,
          emitter
        );
      }

      session.incrementStep();

      // ── Step 9: Save to memory ────────────────────────────────────────────
      if (conversationSession) {
        try {
          conversationSession.appendMessage("user", enrichedContext.task.userPrompt, {
            requestId: enrichedContext.requestId,
            intent:    intentResult.intent,
            page:      enrichedContext.location?.page,
            moduleId:  enrichedContext.location?.moduleId,
          });
          conversationSession.appendMessage("assistant", providerResult.text, {
            requestId: enrichedContext.requestId,
            sources:   providerResult.sources,
          });
          await ConversationMemory.saveSession(conversationSession);
          emitter.emit(AGENT_EVENTS.MEMORY_SAVED, { conversationId });
        } catch (saveErr) {
          agentLogger.warn("Memory save failed", {
            requestId: enrichedContext.requestId,
            error: saveErr.message,
          });
        }
      }

      // ── Step 10: Build result ─────────────────────────────────────────────
      session.transition(TASK_STATES.COMPLETED);
      plan?.complete();

      const result = AgentResult.success(providerResult.text, {
        requestId:      enrichedContext.requestId,
        conversationId: conversationId,
        planSummary:    plan?.toSummary() || null,
        sources:        providerResult.sources || [],
        metrics: {
          durationMs: session.elapsedMs,
          provider:   providerResult.provider,
          model:      providerResult.model,
        },
        // Step 2: return context summary for frontend display
        contextSummary: SystemPromptBuilder.buildSummaryLine(enrichedContext),
        eventLog: emitter.getLog(),
      });

      emitter.emit(AGENT_EVENTS.RESPONSE_GENERATED, {
        answerLength: providerResult.text?.length || 0,
        provider:     providerResult.provider,
      });

      emitter.emit(AGENT_EVENTS.RUN_COMPLETED, {
        requestId:  enrichedContext.requestId,
        durationMs: session.elapsedMs,
      });

      // Structured log on every successful request
      agentLogger.info("Agent run completed", {
        requestId:  enrichedContext.requestId,
        userId:     enrichedContext.user.id,
        role:       enrichedContext.user.role,
        intent:     intentResult.intent,
        page:       enrichedContext.location?.page,
        moduleId:   enrichedContext.location?.moduleId,
        durationMs: session.elapsedMs,
        provider:   providerResult.provider,
      });

      return result;

    } catch (err) {
      session.transitionIfValid(TASK_STATES.FAILED);
      const agentErr = AgentErrors.wrap(err);

      emitter.emit(AGENT_EVENTS.RUN_FAILED, {
        requestId:  context.requestId,
        errorCode:  agentErr.code,
        durationMs: session.elapsedMs,
      });

      agentLogger.error("Agent run failed", agentErr, {
        requestId:      context.requestId,
        conversationId: context.conversationId,
        userId:         context.user?.id,
        intent:         context.task?.intent,
      });

      return AgentResult.fromAgentError(agentErr, {
        requestId:      context.requestId,
        conversationId: context.conversationId,
        metrics: {
          durationMs: session.elapsedMs,
        },
        eventLog: emitter.getLog(),
      });
    }
  }

  // ── Private: Direct Provider Execution ─────────────────────────────────

  async _executeViaProvider(context, intentResult, emitter) {
    // Build messages array from conversation history + current message
    const messages = [
      ...ConversationMemory.formatForLLM(context.conversation.recentMessages),
      { role: "user", content: context.task.userPrompt },
    ];

    // Use SystemPromptBuilder for context-aware, structured system prompt (Step 2)
    const systemPrompt = context.toSystemPrompt
      ? context.toSystemPrompt()
      : SystemPromptBuilder.build(context);

    return ProviderRouter.generate(
      {
        messages,
        agentContext: context,
        systemPrompt,
      },
      {
        complexity: intentResult.complexity,
        emitter,
      }
    );
  }
}

// ── Singleton ─────────────────────────────────────────────────────────────
const supervisorAgent = new AgentOrchestrator();

module.exports = { AgentOrchestrator, supervisorAgent };
