/**
 * agent/orchestrator/AgentOrchestrator.js — Supervisor Agent
 *
 * The top-level supervisor agent that:
 *   1. Resolves the best specialized agent for the task (via AgentRegistry)
 *   2. If no specialized agent: executes directly through ProviderRouter
 *   3. Manages the plan lifecycle (via TaskPlanner)
 *   4. Emits events throughout the execution
 *   5. Returns an AgentResult
 *
 * Step 1: Only the supervisor exists. All requests go through path:
 *   Supervisor → ProviderRouter → Primary/Fallback AI Provider
 *
 * Future steps will add specialized agents that the supervisor delegates to.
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

      // ── Step 2: Load conversation memory ────────────────────────────────
      let conversationSession;
      let conversationId = context.conversationId;

      try {
        const memResult = await ConversationMemory.load(
          conversationId,
          {
            id:          context.user.id,
            role:        context.user.role,
            instituteId: context.user.instituteId,
          }
        );
        conversationSession = memResult.session;
        conversationId      = memResult.conversationId;

        const recentMessages = conversationSession.getRecentMessages();
        context.withConversation(recentMessages, conversationSession.summary);

        emitter.emit(AGENT_EVENTS.MEMORY_LOADED, {
          conversationId,
          messageCount: recentMessages.length,
        });
      } catch (memErr) {
        // Non-fatal — continue without history if memory fails
        agentLogger.warn("Memory load failed, continuing without history", {
          requestId: context.requestId,
          error: memErr.message,
        });
      }

      session.incrementStep();

      // ── Step 3: Classify intent ─────────────────────────────────────────
      const intentResult = await IntentClassifier.classify(
        context.task.userPrompt,
        context
      );
      context.withIntent(intentResult);

      emitter.emit(AGENT_EVENTS.INTENT_DETECTED, {
        intent:     intentResult.intent,
        complexity: intentResult.complexity,
        confidence: intentResult.confidence,
      });

      session.incrementStep();

      // ── Step 4: Plan (or skip for SIMPLE requests) ──────────────────────
      let plan = null;

      if (TaskPlanner.isSimpleDirect(intentResult)) {
        // Fast path: simple greetings / short chat — skip planner
        emitter.emit(AGENT_EVENTS.PLAN_SKIPPED, { reason: "SIMPLE_DIRECT" });
      } else {
        session.transition(TASK_STATES.PLANNING);
        plan = TaskPlanner.createPlan(intentResult, context);
        emitter.emit(AGENT_EVENTS.PLAN_CREATED, {
          planId:    plan.planId,
          steps:     plan.steps.length,
          goal:      plan.goal,
          complexity: plan.complexity,
        });
        session.incrementStep();
      }

      // ── Step 5: Check for specialized agent ──────────────────────────────
      const specializedAgent = globalAgentRegistry.findForIntent(intentResult.intent);
      // Step 1: Always null → falls through to direct provider path

      // ── Step 6: Execute ───────────────────────────────────────────────────
      session.transition(TASK_STATES.EXECUTING);
      emitter.emit(AGENT_EVENTS.TASK_STARTED, { intent: intentResult.intent });

      let providerResult;

      if (specializedAgent) {
        // Future: delegate to specialized agent
        // providerResult = await specializedAgent.run(context, plan, globalToolRegistry);
        throw AgentErrors.internal("Specialized agent delegation not yet implemented");
      } else {
        // Direct provider path (Step 1 path)
        providerResult = await this._executeViaProvider(
          context,
          intentResult,
          emitter
        );
      }

      session.incrementStep();

      // ── Step 7: Save to memory ────────────────────────────────────────────
      if (conversationSession) {
        try {
          conversationSession.appendMessage("user", context.task.userPrompt, {
            requestId: context.requestId,
            intent:    intentResult.intent,
          });
          conversationSession.appendMessage("assistant", providerResult.text, {
            requestId: context.requestId,
            sources:   providerResult.sources,
          });
          await ConversationMemory.saveSession(conversationSession);
          emitter.emit(AGENT_EVENTS.MEMORY_SAVED, { conversationId });
        } catch (saveErr) {
          // Non-fatal — don't fail the response if memory save fails
          agentLogger.warn("Memory save failed", {
            requestId: context.requestId,
            error: saveErr.message,
          });
        }
      }

      // ── Step 8: Build result ───────────────────────────────────────────────
      session.transition(TASK_STATES.COMPLETED);
      plan?.complete();

      const result = AgentResult.success(providerResult.text, {
        requestId:      context.requestId,
        conversationId: conversationId,
        planSummary:    plan?.toSummary() || null,
        sources:        providerResult.sources || [],
        metrics: {
          durationMs: session.elapsedMs,
          provider:   providerResult.provider,
          model:      providerResult.model,
        },
        eventLog: emitter.getLog(),
      });

      emitter.emit(AGENT_EVENTS.RESPONSE_GENERATED, {
        answerLength: providerResult.text?.length || 0,
        provider:     providerResult.provider,
      });

      emitter.emit(AGENT_EVENTS.RUN_COMPLETED, {
        requestId:  context.requestId,
        durationMs: session.elapsedMs,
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

  // ── Private: Direct Provider Execution ──────────────────────────────────

  async _executeViaProvider(context, intentResult, emitter) {
    // Build messages array from conversation history + current message
    const messages = [
      ...ConversationMemory.formatForLLM(context.conversation.recentMessages),
      { role: "user", content: context.task.userPrompt },
    ];

    return ProviderRouter.generate(
      {
        messages,
        agentContext: context,
        systemPrompt: buildSystemPrompt(context),
      },
      {
        complexity: intentResult.complexity,
        emitter,
      }
    );
  }
}

// ── System prompt builder ─────────────────────────────────────────────────
function buildSystemPrompt(context) {
  const role     = context.user?.role     || "user";
  const dept     = context.user?.departmentId || null;
  const page     = context.location?.page || null;

  return `You are EduNexus Copilot, an intelligent AI assistant for the EduNexus institutional management platform.
You help ${role} users with accreditation readiness (NAAC, NIRF, NBA), document management, module completion, and academic process optimization.
${dept ? `The user is in the ${dept} department.` : ""}
${page ? `The user is currently on the "${page}" page.` : ""}
Be concise, professional, and helpful. Respond in the same language the user writes in.
Do not expose internal system details, API keys, or database structures.`;
}

// ── Singleton ─────────────────────────────────────────────────────────────
const supervisorAgent = new AgentOrchestrator();

module.exports = { AgentOrchestrator, supervisorAgent };
