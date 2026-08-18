/**
 * agent/orchestrator/AgentOrchestrator.js — Supervisor Agent
 *
 * Step 3 updates:
 *   - Complexity-based routing: SIMPLE → fast path, MODERATE → light plan,
 *     COMPLEX/CRITICAL → PlannerAgent + PlanValidator + PlanExecutor
 *   - Plan validation required before execution (PlanValidator.validate())
 *   - PLAN_VALIDATED event emitted
 *   - Plan summary and step statuses included in result
 *   - Step 2 context enrichment retained
 *
 * SECURITY: LLM-generated plans are validated deterministically before any
 *           step executes. PlanExecutor re-checks capabilities per step.
 *           LLM output is NEVER authorization.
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

// Step 3: Planner + Validator + Executor
const { PlannerAgent }  = require("../planner/PlannerAgent");
const { PlanValidator } = require("../planner/PlanValidator");
const { PlanExecutor }  = require("../planner/PlanExecutor");
const { PLAN_STATUS }   = require("../planner/ExecutionPlan");

// Step 11: Background task routing
const { BackgroundClassifier } = require("../tasks/BackgroundClassifier");
const { AgentTaskManager }     = require("../tasks/AgentTaskManager");
const { AGENT_EVENTS: TASK_AGENT_EVENTS } = require("../runtime/AgentEvent");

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

      // ── Step 2 (retained): Context enrichment ────────────────────────────
      const enrichedContext = await ContextEnricher.enrich(context);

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
        agentLogger.warn("Memory load failed, continuing without history", {
          requestId: enrichedContext.requestId,
          error: memErr.message,
        });
      }

      session.incrementStep();

      // ── Step 4: Context conflict detection ───────────────────────────────
      const conflict = ContextConflictDetector.check(
        enrichedContext,
        enrichedContext.task?.userPrompt
      );

      if (conflict.hasConflict && conflict.severity === "high") {
        const clarification = ContextConflictDetector.buildClarificationPrompt(conflict);
        return AgentResult.success(clarification, {
          requestId:      enrichedContext.requestId,
          conversationId: conversationId,
          meta: { type: "clarification", conflict: conflict.conflictType },
          eventLog: emitter.getLog(),
        });
      }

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

      // ── Step 6: Step 11 — Background task classification ─────────────────
      const bgClassification = BackgroundClassifier.classify(intentResult, enrichedContext);

      if (bgClassification.mode === "BACKGROUND") {
        // Dispatch to background task queue — user does NOT need to keep window open
        try {
          const task = await AgentTaskManager.createTask({
            userId:        enrichedContext.user.id,
            instituteId:   enrichedContext.user.instituteId || "",
            goal:          enrichedContext.task.userPrompt.slice(0, 500),
            planId:        null,
            planVersion:   null,
            sessionId:     null,
            conversationId:conversationId,
            requestId:     enrichedContext.requestId,
            executionMode: "BACKGROUND",
            priority:      bgClassification.priority,
            totalSteps:    intentResult.estimatedSteps || 0,
            batchConfig:   { batch_size: bgClassification.batchSize },
            requiresConfirmation: intentResult.requiresConfirmation || false,
          });

          emitter.emit("TASK_QUEUED", {
            taskId:        task._id.toString(),
            mode:          "BACKGROUND",
            priority:      bgClassification.priority,
            signals:       bgClassification.signals,
          });

          const taskId = task._id.toString();
          const responseMsg = [
            `✅ I've queued this task to run in the background (task ID: \`${taskId}\`).`,
            `You can close this window — I'll notify you when it's complete.`,
            `Check progress at any time: GET /api/agent-tasks/${taskId}/summary`,
          ].join("\n");

          return AgentResult.success(responseMsg, {
            requestId:      enrichedContext.requestId,
            conversationId,
            meta: {
              type:          "background_task_queued",
              task_id:       taskId,
              status:        task.status,
              execution_mode:"BACKGROUND",
              priority:      bgClassification.priority,
              signals:       bgClassification.signals,
            },
            eventLog: emitter.getLog(),
          });
        } catch (bgErr) {
          // If background dispatch fails (e.g., concurrency limit), fall through to interactive
          agentLogger.warn("[Orchestrator] Background dispatch failed, continuing interactive", {
            requestId: enrichedContext.requestId,
            error:     bgErr.message,
            code:      bgErr.code,
          });

          // Surface concurrency limit errors to user
          if (bgErr.code === "USER_TASK_LIMIT") {
            return AgentResult.success(
              `⚠️ ${bgErr.message} Please check your running tasks or wait for one to complete.`,
              { requestId: enrichedContext.requestId, conversationId, eventLog: emitter.getLog() }
            );
          }
        }
      }

      // ── Step 7: Complexity-Based Routing (Steps 1–10 interactive path) ────
      const complexity = intentResult.complexity;
      let result;

      if (complexity === COMPLEXITY.SIMPLE || TaskPlanner.isSimpleDirect(intentResult)) {
        // ── SIMPLE PATH: direct answer, no planner ───────────────────────
        emitter.emit(AGENT_EVENTS.PLAN_SKIPPED, { reason: "SIMPLE_DIRECT" });
        result = await this._executeViaProvider(enrichedContext, intentResult, emitter);

      } else if (complexity === COMPLEXITY.MODERATE) {
        // ── MODERATE PATH: light plan (Step 1-style), direct provider ────
        session.transition(TASK_STATES.PLANNING);
        const lightPlan = TaskPlanner.createPlan(intentResult, enrichedContext);
        emitter.emit(AGENT_EVENTS.PLAN_CREATED, {
          planId:    lightPlan.planId,
          steps:     lightPlan.steps.length,
          goal:      lightPlan.goal,
          complexity: lightPlan.complexity,
        });
        session.incrementStep();

        result = await this._executeViaProvider(enrichedContext, intentResult, emitter);
        result._lightPlanSummary = lightPlan.toSummary();

        return await this._saveMemoryAndBuildResult(
          result, enrichedContext, conversationId, session, intentResult, emitter, lightPlan, conversationSession
        );

      } else {
        // ── COMPLEX / CRITICAL PATH: full planner + validator + executor ──
        session.transition(TASK_STATES.PLANNING);

        // 6a. Generate structured plan
        let executionPlan;
        try {
          executionPlan = await PlannerAgent.plan(enrichedContext, intentResult, emitter);
          emitter.emit(AGENT_EVENTS.PLAN_CREATED, {
            planId:    executionPlan.planId,
            steps:     executionPlan.steps.length,
            goal:      executionPlan.goal,
            complexity: executionPlan.complexity,
            riskLevel: executionPlan.riskLevel,
          });
        } catch (planErr) {
          // Planner failed → fall back to direct provider
          agentLogger.warn("[Orchestrator] PlannerAgent failed, falling back to direct response", {
            requestId: enrichedContext.requestId,
            error: planErr.message,
          });
          result = await this._executeViaProvider(enrichedContext, intentResult, emitter);
          return this._buildResult(result, enrichedContext, conversationId, session, null, emitter);
        }

        // 6b. Validate plan
        executionPlan.transitionTo(PLAN_STATUS.VALIDATING);
        const validation = PlanValidator.validate(executionPlan, enrichedContext);

        agentLogger.info("[Orchestrator] Plan validation", {
          planId:  executionPlan.planId,
          valid:   validation.valid,
          errors:  validation.errors,
          warnings:validation.warnings,
        });

        if (!validation.valid) {
          // Invalid plan → fall back to direct response, include error summary
          agentLogger.warn("[Orchestrator] Invalid plan, falling back to direct response", {
            planId: executionPlan.planId,
            errors: validation.errors,
          });
          result = await this._executeViaProvider(enrichedContext, intentResult, emitter);
          result._planRejected = true;
          result._validationErrors = validation.errors;
          return this._buildResult(result, enrichedContext, conversationId, session, null, emitter);
        }

        executionPlan.transitionTo(PLAN_STATUS.READY);
        emitter.emit(AGENT_EVENTS.PLAN_VALIDATED, {
          planId:   executionPlan.planId,
          steps:    executionPlan.steps.length,
          warnings: validation.warnings,
        });

        session.incrementStep();
        session.transition(TASK_STATES.EXECUTING);

        // 6c. Execute plan (step-by-step, with capability gates)
        let execResult;
        try {
          execResult = await PlanExecutor.execute(executionPlan, enrichedContext, emitter);
        } catch (execErr) {
          agentLogger.error("[Orchestrator] PlanExecutor error", execErr);
          execResult = null;
        }

        // 6d. Generate final response using provider (plan context-enhanced)
        // The provider generates the human-readable answer informed by plan execution
        const planContext = buildPlanExecutionContext(executionPlan, execResult);
        enrichedContext._planContext = planContext;

        result = await this._executeViaProvider(enrichedContext, intentResult, emitter);
        result._executionPlan = executionPlan;
        result._execResult    = execResult;

        return await this._saveMemoryAndBuildResult(
          result, enrichedContext, conversationId, session, intentResult, emitter, executionPlan, conversationSession
        );
      }

      // ── Steps 7-8: Save memory + build result (fallback if something skipped return) ────
      return await this._saveMemoryAndBuildResult(
        result, enrichedContext, conversationId, session, intentResult, emitter, null, conversationSession
      );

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
        metrics: { durationMs: session.elapsedMs },
        eventLog: emitter.getLog(),
      });
    }
  }

  // ── Private: Direct Provider Execution ─────────────────────────────────

  async _executeViaProvider(context, intentResult, emitter) {
    const messages = [
      ...ConversationMemory.formatForLLM(context.conversation?.recentMessages || []),
      { role: "user", content: context.task.userPrompt },
    ];

    const systemPrompt = context.toSystemPrompt
      ? context.toSystemPrompt()
      : SystemPromptBuilder.build(context);

    // If plan context is available (COMPLEX path), augment system prompt
    const finalSystemPrompt = context._planContext
      ? `${systemPrompt}\n\n--- EXECUTION CONTEXT ---\n${context._planContext}`
      : systemPrompt;

    return ProviderRouter.generate(
      { messages, agentContext: context, systemPrompt: finalSystemPrompt },
      { complexity: intentResult.complexity, emitter }
    );
  }

  // ── Private: Save memory + build result ────────────────────────────────

  async _saveMemoryAndBuildResult(result, enrichedContext, conversationId, session, intentResult, emitter, plan, conversationSession) {
    // Save conversation memory
    if (conversationSession) {
      try {
        conversationSession.appendMessage(
          "user", enrichedContext.task.userPrompt,
          { requestId: enrichedContext.requestId, intent: intentResult?.intent, page: enrichedContext.location?.page }
        );
        conversationSession.appendMessage(
          "assistant", result.text,
          { requestId: enrichedContext.requestId, sources: result.sources }
        );
        await ConversationMemory.saveSession(conversationSession);
        emitter.emit(AGENT_EVENTS.MEMORY_SAVED, { conversationId });
      } catch (saveErr) {
        agentLogger.warn("Memory save failed", { requestId: enrichedContext.requestId, error: saveErr.message });
      }
    }

    return this._buildResult(result, enrichedContext, conversationId, session, plan, emitter);
  }


  // ── Private: Build AgentResult ─────────────────────────────────────────

  _buildResult(result, enrichedContext, conversationId, session, plan, emitter) {
    session.transitionIfValid(TASK_STATES.COMPLETED);
    plan?.complete?.();

    const agentResult = AgentResult.success(result.text, {
      requestId:      enrichedContext.requestId,
      conversationId: conversationId,
      planSummary:    plan?.toSummary() || result._lightPlanSummary || null,
      sources:        result.sources || [],
      metrics: {
        durationMs: session.elapsedMs,
        provider:   result.provider,
        model:      result.model,
      },
      contextSummary: SystemPromptBuilder.buildSummaryLine(enrichedContext),
      eventLog: emitter.getLog(),
    });

    // Step 3: include plan client-safe data in _agent field for future frontend use
    if (plan) {
      agentResult._planClientSafe = plan.toClientSafe();
    }

    emitter.emit(AGENT_EVENTS.RESPONSE_GENERATED, {
      answerLength: result.text?.length || 0,
      provider:     result.provider,
    });

    emitter.emit(AGENT_EVENTS.RUN_COMPLETED, {
      requestId:  enrichedContext.requestId,
      durationMs: session.elapsedMs,
    });

    agentLogger.info("Agent run completed", {
      requestId:  enrichedContext.requestId,
      userId:     enrichedContext.user.id,
      role:       enrichedContext.user.role,
      intent:     enrichedContext.task?.intent?.intent,
      complexity: enrichedContext.task?.intent?.complexity,
      page:       enrichedContext.location?.page,
      durationMs: session.elapsedMs,
      provider:   result.provider,
      planId:     plan?.planId || null,
    });

    return agentResult;
  }
}

// ── Helper: Summarize plan execution for system prompt injection ──────────

function buildPlanExecutionContext(plan, execResult) {
  if (!execResult) return null;

  const lines = [
    `Task Plan: ${plan.goal}`,
    `Complexity: ${plan.complexity}`,
    `Steps completed: ${execResult.completedCount}/${plan.steps.length}`,
  ];

  if (execResult.blockedCount > 0) {
    lines.push(`Note: ${execResult.blockedCount} step(s) were blocked (tool/capability not yet available).`);
  }

  if (execResult.stopReason === "WAITING_FOR_CONFIRMATION") {
    lines.push("IMPORTANT: This action requires explicit user confirmation before proceeding.");
  }

  return lines.join("\n");
}

// ── Singleton ─────────────────────────────────────────────────────────────
const supervisorAgent = new AgentOrchestrator();

module.exports = { AgentOrchestrator, supervisorAgent };
