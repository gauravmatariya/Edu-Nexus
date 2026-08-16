"""
app/services/tools/knowledge_tools.py — Step 5: Knowledge Tool Execute Functions

Implements the async execute functions for:
  knowledge.search  — hybrid retrieval with scope enforcement
  knowledge.get     — retrieve a specific chunk by chunk_id

SECURITY:
  - institute_id ALWAYS from agent_context (never from LLM args)
  - Only ACTIVE + INDEXED chunks returned
  - Output sanitised through KnowledgeChunkRecord schema (no DB internals)
  - USER-scoped chunks verified against user_id
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from app.db.connection import get_db
from app.services.knowledge.knowledge_document import (
    KnowledgeChunk,
    KnowledgeStatus,
)
from app.services.knowledge.retrieval_pipeline import retrieve_knowledge, RAG_TOP_K
from app.services.tools.tool_schemas import (
    KnowledgeChunkRecord,
    KnowledgeGetInput,
    KnowledgeSearchInput,
    KnowledgeSearchOutput,
)

logger = logging.getLogger("ai_backend.tools.knowledge")


# ── knowledge.search ──────────────────────────────────────────────────────────

async def knowledge_search_execute(
    agent_context: Dict[str, Any],
    args: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Execute knowledge.search: run hybrid retrieval and return
    sanitised KnowledgeChunkRecord objects.

    The institute_id is ALWAYS sourced from agent_context — args cannot override.
    """
    # Validate input through Pydantic schema
    inp = KnowledgeSearchInput(**args)

    grounding_text, citations, has_results = await retrieve_knowledge(
        query         = inp.query,
        agent_context = agent_context,
        module_id     = inp.module_id,
        form_id       = inp.form_id,
        department    = inp.department,
        source_types  = inp.source_types,
        top_k         = inp.top_k,
    )

    # Build safe chunk records from citations
    chunk_records = []
    for cit in citations:
        chunk_records.append(KnowledgeChunkRecord(
            chunk_id         = cit.get("chunk_id", ""),
            title            = cit.get("title", ""),
            text_preview     = cit.get("text_preview", ""),
            section          = cit.get("section"),
            page             = cit.get("page"),
            source_type      = cit.get("source_type", ""),
            source_authority = cit.get("source_authority", ""),
            source_filename  = cit.get("source_filename"),
            version          = cit.get("version", 1),
            semantic_score   = cit.get("semantic_score", 0.0),
            rerank_score     = cit.get("rerank_score", 0.0),
        ))

    output = KnowledgeSearchOutput(
        chunks               = chunk_records,
        total_found          = len(chunk_records),
        search_method        = "hybrid",
        has_results          = has_results,
        query_used           = inp.query,
        insufficient_evidence= not has_results,
    )

    return output.model_dump()


# ── knowledge.get ─────────────────────────────────────────────────────────────

async def knowledge_get_execute(
    agent_context: Dict[str, Any],
    args: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Execute knowledge.get: retrieve a specific chunk by chunk_id.

    Scope validation is always performed — the user cannot retrieve
    a chunk that doesn't belong to their institute/user scope.
    """
    inp = KnowledgeGetInput(**args)
    user = agent_context.get("user", {})
    institute_id = user.get("instituteId", user.get("institute_id", ""))
    user_id      = user.get("id", "")

    db = get_db()

    if not inp.chunk_id and not inp.knowledge_id:
        return {"error": "chunk_id or knowledge_id is required", "found": False}

    # Build query
    query: Dict[str, Any] = {"status": KnowledgeStatus.ACTIVE.value}
    if inp.chunk_id:
        query["chunk_id"] = inp.chunk_id
    else:
        query["knowledge_id"] = inp.knowledge_id

    raw = await db.knowledgechunks.find_one(query)
    if not raw:
        return {"found": False, "error": "Knowledge chunk not found or not active."}

    chunk = KnowledgeChunk.from_mongo(raw)

    # ── Scope validation ──────────────────────────────────────────────────
    if not chunk.scope.allows_access(
        user_institute=institute_id,
        user_id=user_id,
    ):
        logger.warning(
            "[knowledge.get] Scope violation attempt: user=%s, institute=%s, chunk_scope=%s",
            user_id, institute_id, chunk.scope.model_dump()
        )
        return {"found": False, "error": "Knowledge chunk not found or not active."}

    record = KnowledgeChunkRecord(
        chunk_id         = chunk.chunk_id,
        title            = chunk.title,
        text_preview     = chunk.text_preview or chunk.text[:300],
        section          = chunk.section,
        page             = chunk.page,
        source_type      = chunk.source_type.value,
        source_authority = chunk.source_authority.value,
        source_filename  = chunk.source_filename,
        version          = chunk.version,
    )
    return {"found": True, "chunk": record.model_dump()}
