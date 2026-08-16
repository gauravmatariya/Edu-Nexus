"""
app/services/agents/knowledge_agent.py — Step 5: KnowledgeAgent

Responsibilities:
  1. Identify knowledge need from intent + user prompt
  2. Call knowledge.search (through ToolExecutor → ToolRegistry)
  3. Evaluate relevance of retrieved chunks
  4. Return KnowledgeAgentResult with grounding_context, citations, has_knowledge
  5. Report insufficient evidence honestly when no relevant knowledge found

Contrast with DataAgent:
  DataAgent  → "How many incomplete submissions do I have?" (live data)
  KnowledgeAgent → "What does the Publications field mean?" (knowledge)
  Both combined → "Why is my Publications record incomplete?" (data + knowledge)

SECURITY:
  - Uses ToolExecutor (not direct DB access)
  - Institute scope enforced by retrieval_pipeline (sourced from agent_context)
  - No raw LLM hallucination of citations — only retrieved chunk metadata
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from ..tools.tool_executor import ToolExecutor, ToolErrorCode
from ..tools.tool_schemas import ToolResult, KnowledgeSearchOutput
from ..agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType

try:
    from ..agents.base_agent import BaseAgent
    from ..ai.provider_registry import ModelCapability
    _BASE_AVAILABLE = True
except ImportError:
    BaseAgent = object
    _BASE_AVAILABLE = False

logger = logging.getLogger("ai_backend.agents.knowledge")


# ── KnowledgeAgentResult ──────────────────────────────────────────────────────

@dataclass
class KnowledgeAgentResult:
    """
    Result returned by KnowledgeAgent.run().
    Structured for injection into ReasoningEngine.chat_completion().
    """
    has_knowledge:        bool                = False
    insufficient_evidence: bool              = False
    grounding_context:    str                = ""    # formatted evidence for LLM prompt
    citations:            List[Dict[str, Any]] = field(default_factory=list)
    tools_executed:       List[str]          = field(default_factory=list)
    error:                Optional[str]      = None

    @property
    def is_complete_failure(self) -> bool:
        return bool(self.error) and not self.has_knowledge


# ── Intent → query mapping ────────────────────────────────────────────────────
# Maps common prompt keywords to knowledge search queries

KNOWLEDGE_KEYWORD_QUERIES = {
    "kya hai":          "definition explanation",
    "what is":          "definition explanation",
    "what does":        "field definition explanation",
    "how does":         "how it works workflow",
    "mandatory":        "mandatory required fields",
    "required":         "mandatory required fields",
    "section":          "section description definition",
    "publication":      "publications section form definition",
    "how to fill":      "how to fill form instructions",
    "form kya":         "form definition purpose",
    "module kya":       "module description purpose",
    "kyun":             "reason explanation cause",
    "incomplete kyun":  "incomplete submission reason required fields",
    "template":         "template definition usage",
    "policy":           "policy guidelines rules",
}


def _enrich_query(user_prompt: str, agent_context: Dict[str, Any]) -> str:
    """Enrich user prompt with EduNexus-specific terms for better retrieval."""
    workspace = agent_context.get("workspace", {})
    enriched_parts = [user_prompt]

    # Add current module/form context to query if available
    if workspace.get("module_name"):
        enriched_parts.append(f"module: {workspace['module_name']}")
    if workspace.get("form_name"):
        enriched_parts.append(f"form: {workspace['form_name']}")

    # Check for keyword signal patterns
    prompt_lower = user_prompt.lower()
    for kw, expansion in KNOWLEDGE_KEYWORD_QUERIES.items():
        if kw in prompt_lower:
            enriched_parts.append(expansion)
            break

    return " ".join(enriched_parts)[:500]


# ── KnowledgeAgent ────────────────────────────────────────────────────────────

class KnowledgeAgent(BaseAgent if _BASE_AVAILABLE else object):
    """
    Retrieves and evaluates EduNexus knowledge for AI-grounded responses.

    Step 6: Now extends BaseAgent for multi-agent compatibility.
    Backward compatible: run() still works as before.

    Does NOT access the database directly.
    All retrieval goes through ToolExecutor → knowledge.search → retrieval_pipeline.
    """

    # BaseAgent class attributes
    name = "KnowledgeAgent"
    version = "2.0"
    task_types = ["knowledge", "rag", "search"]
    required_model_capabilities = set()
    preferred_complexity = "moderate"
    prefers_tools = True

    def __init__(self, executor: Optional[ToolExecutor] = None):
        if _BASE_AVAILABLE:
            super().__init__()
        self._executor = executor or ToolExecutor()

    async def run(
        self,
        *,
        user_prompt:   str,
        agent_context: Dict[str, Any],
        module_id:     Optional[str] = None,
        form_id:       Optional[str] = None,
        department:    Optional[str] = None,
        top_k:         int = 5,
        request_id:    Optional[str] = None,
    ) -> KnowledgeAgentResult:
        """
        Execute knowledge retrieval for a given user prompt.

        Returns KnowledgeAgentResult with grounding_context ready for LLM injection.
        """
        result = KnowledgeAgentResult()

        # ── Build search args ─────────────────────────────────────────────
        enriched_query = _enrich_query(user_prompt, agent_context)

        # Extract context from agent_context workspace
        workspace = agent_context.get("workspace", {})
        effective_module_id = module_id or workspace.get("module_id")
        effective_form_id   = form_id   or workspace.get("form_id")

        args: Dict[str, Any] = {
            "query":  enriched_query,
            "top_k":  min(top_k, 5),
        }
        if effective_module_id:
            args["module_id"] = effective_module_id
        if effective_form_id:
            args["form_id"] = effective_form_id
        if department:
            args["department"] = department

        # ── Execute knowledge.search through ToolExecutor ─────────────────
        tool_result: ToolResult = await self._executor.execute(
            tool_name     = "knowledge.search",
            args          = args,
            agent_context = agent_context,
            request_id    = request_id,
        )
        result.tools_executed.append("knowledge.search")

        if not tool_result.success:
            if tool_result.error_code == ToolErrorCode.TOOL_DENIED:
                result.error = "Knowledge retrieval not permitted for this user role."
            else:
                result.error = "Knowledge search temporarily unavailable."
            logger.warning("[KnowledgeAgent] knowledge.search failed: %s", tool_result.error)
            return result

        # ── Parse output ──────────────────────────────────────────────────
        data = tool_result.data or {}
        chunks        = data.get("chunks", [])
        has_results   = data.get("has_results", False)
        insuff        = data.get("insufficient_evidence", True)
        search_method = data.get("search_method", "hybrid")

        if not has_results or not chunks:
            result.insufficient_evidence = True
            logger.info("[KnowledgeAgent] No knowledge found for: '%s'", user_prompt[:80])
            return result

        # ── Evaluate relevance ────────────────────────────────────────────
        # Filter out low-rerank chunks (additional client-side relevance gate)
        relevant_chunks = [c for c in chunks if c.get("rerank_score", 0) > 0.1 or
                           c.get("semantic_score", 0) > 0.2]
        if not relevant_chunks:
            relevant_chunks = chunks[:3]  # fallback: take top 3

        # ── Build grounding context ───────────────────────────────────────
        result.grounding_context = _format_grounding(relevant_chunks, user_prompt)
        result.citations = [_to_citation(c) for c in relevant_chunks]
        result.has_knowledge = True
        result.insufficient_evidence = False

        logger.info(
            "[KnowledgeAgent] ✓ %d chunks returned (method=%s) for '%s'",
            len(relevant_chunks), search_method, user_prompt[:60]
        )
        return result

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        """
        Step 6: BaseAgent-compatible execute() method.
        Wraps existing run() and returns structured AgentOutput.
        """
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})

        user_goal = message.input_data.get("user_goal", message.purpose)
        agent_context = {
            k: v for k, v in message.input_data.items()
            if k not in ("user_goal", "purpose")
        }
        if not agent_context:
            agent_context = ctx.agent_context

        try:
            result = await self.run(
                user_prompt=user_goal,
                agent_context=agent_context,
                request_id=ctx.task_id,
            )

            if result.is_complete_failure:
                return AgentOutput.failure(self.name, ctx.task_id, result.error or "Knowledge retrieval failed")

            findings = []
            if result.has_knowledge:
                findings.append(f"Retrieved {len(result.citations)} knowledge citations")
            elif result.insufficient_evidence:
                findings.append("No relevant knowledge found")

            return AgentOutput.success_result(
                agent=self.name,
                task_id=ctx.task_id,
                summary=f"Knowledge retrieval completed using {result.tools_executed}.",
                data={
                    "has_knowledge": result.has_knowledge,
                    "insufficient_evidence": result.insufficient_evidence,
                    "grounding_context": result.grounding_context,
                    "citations": result.citations,
                    "tools_executed": result.tools_executed,
                },
                findings=findings,
                warnings=[result.error] if result.error else [],
                confidence=0.8 if result.has_knowledge else 0.4,
            )
        except Exception as e:
            return AgentOutput.failure(self.name, ctx.task_id, str(e)[:120])


# ── Formatting helpers ────────────────────────────────────────────────────────

def _format_grounding(chunks: List[Dict[str, Any]], query: str) -> str:
    lines = [
        "=== EDUNEXUS KNOWLEDGE BASE ===",
        f"Query context: {query[:200]}",
        "",
    ]
    for i, chunk in enumerate(chunks, 1):
        authority_label = {
            "HIGH":   "Official",
            "MEDIUM": "Approved",
            "LOW":    "Reference",
        }.get(chunk.get("source_authority", "LOW"), "Reference")

        title   = chunk.get("title", "EduNexus Document")
        section = chunk.get("section", "")
        page    = chunk.get("page")

        location = f"Section: {section}" if section else ""
        if page:
            location += f" | Page {page}" if location else f"Page {page}"

        lines.append(
            f"[{i}] {title} ({authority_label}){' — ' + location if location else ''}"
        )
        lines.append(chunk.get("text_preview", "")[:300])
        lines.append("")

    lines.append("=== END KNOWLEDGE ===")
    return "\n".join(lines)


def _to_citation(chunk: Dict[str, Any]) -> Dict[str, Any]:
    """Safe citation — no internal IDs, no institute_id, no user_id."""
    return {
        "title":            chunk.get("title", ""),
        "source_type":      chunk.get("source_type", ""),
        "source_authority": chunk.get("source_authority", ""),
        "section":          chunk.get("section"),
        "page":             chunk.get("page"),
        "version":          chunk.get("version", 1),
        "source_filename":  chunk.get("source_filename"),
    }
