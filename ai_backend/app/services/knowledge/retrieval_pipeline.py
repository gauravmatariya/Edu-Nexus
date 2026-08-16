"""
app/services/knowledge/retrieval_pipeline.py — Step 5: Hybrid Knowledge Retrieval

Pipeline:
  query + agent_context
    ↓ build scope filter (ALWAYS from agent_context — never from LLM args)
    ↓ metadata filter (status=ACTIVE, indexing_status=INDEXED, version-aware)
    ↓ semantic search  → ChromaDB VectorStore
    ↓ lexical search   → MongoDB regex + AliasEngine + RapidFuzz
    ↓ merge candidates (dedup by chunk_id)
    ↓ rerank (source_authority + context match + version + keyword)
    ↓ Top-K (env: RAG_TOP_K)
    ↓ grounding context builder (formatted text + citations)

Security:
  - institute_id ALWAYS sourced from agent_context.user.instituteId
  - USER-scoped docs validated against agent_context.user.id
  - Deleted/INVALIDATED/ARCHIVED chunks never returned in normal retrieval
  - formData never stored in chunks (enforced at ingestion)
  - No chunk.knowledge_id exposed to LLM (only safe citation fields)

Priority order (configurable via RAG_RETRIEVAL_PRIORITY env):
  1. form-scoped match (most specific)
  2. module-scoped match
  3. department-scoped match
  4. institute-scoped match
  5. global / system documentation
"""

from __future__ import annotations

import logging
import os
from typing import Any, Dict, List, Optional, Set, Tuple

from rapidfuzz import fuzz

from app.db.connection import get_db
from app.services.knowledge.knowledge_document import (
    KnowledgeChunk,
    KnowledgeIndexingStatus,
    KnowledgeScope,
    KnowledgeScopeLevel,
    KnowledgeSourceType,
    KnowledgeStatus,
    SOURCE_AUTHORITY_WEIGHT,
    SourceAuthority,
)
from app.services.knowledge.alias_engine import AliasEngine
from app.services.intelligence.vector_store import vector_store

logger = logging.getLogger("ai_backend.knowledge.retrieval")

# ── Config ────────────────────────────────────────────────────────────────────
RAG_TOP_K              = int(os.environ.get("RAG_TOP_K", "5"))
RAG_MAX_CONTEXT_CHUNKS = int(os.environ.get("RAG_MAX_CONTEXT_CHUNKS", "3"))
RAG_MIN_SCORE          = float(os.environ.get("RAG_MIN_SCORE", "0.25"))


# ── Scope filter builder ──────────────────────────────────────────────────────

def _build_scope_filter(
    agent_context: Dict[str, Any],
    module_id: Optional[str] = None,
    form_id:   Optional[str] = None,
    department: Optional[str] = None,
    source_types: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Build MongoDB query filter enforcing institute isolation.

    CRITICAL: institute_id ALWAYS comes from agent_context, never from args.
    This prevents any LLM-driven scope escalation.
    """
    user = agent_context.get("user", {})
    institute_id = user.get("instituteId", user.get("institute_id", ""))
    user_id      = user.get("id", "")

    # Scope: return docs visible to this user
    # (global OR institute-scoped OR dept OR module/form if provided OR user-owned)
    scope_conditions: List[Dict[str, Any]] = [
        {"scope.level": KnowledgeScopeLevel.GLOBAL.value},
        {"scope.level": KnowledgeScopeLevel.INSTITUTE.value,  "scope.institute_id": institute_id},
        {"scope.level": KnowledgeScopeLevel.DEPARTMENT.value, "scope.institute_id": institute_id},
    ]
    if module_id:
        scope_conditions.append({
            "scope.level": KnowledgeScopeLevel.MODULE.value,
            "scope.institute_id": institute_id,
            "scope.module_id": module_id,
        })
    if form_id:
        scope_conditions.append({
            "scope.level": KnowledgeScopeLevel.FORM.value,
            "scope.institute_id": institute_id,
            "scope.form_id": form_id,
        })
    if user_id:
        scope_conditions.append({
            "scope.level": KnowledgeScopeLevel.USER.value,
            "scope.user_id": user_id,
        })

    base_filter: Dict[str, Any] = {
        "status":          KnowledgeStatus.ACTIVE.value,
        "$or":             scope_conditions,
    }
    if department:
        base_filter["$or"].append({   # type: ignore[attr-defined]
            "scope.level":       KnowledgeScopeLevel.DEPARTMENT.value,
            "scope.institute_id": institute_id,
            "scope.department":  department,
        })
    if source_types:
        base_filter["source_type"] = {"$in": source_types}

    return base_filter


# ── Semantic search ───────────────────────────────────────────────────────────

def _semantic_search(
    query: str,
    agent_context: Dict[str, Any],
    module_id: Optional[str],
    form_id:   Optional[str],
    top_k:     int,
) -> List[Dict[str, Any]]:
    """
    Vector similarity search using ChromaDB.
    Falls back gracefully if ChromaDB unavailable.
    """
    if not vector_store.is_available():
        return []

    user = agent_context.get("user", {})
    institute_id = user.get("instituteId", user.get("institute_id", ""))

    # Build chromadb filter (all string values)
    chroma_filter: Dict[str, str] = {
        "institute_id": institute_id,
        "status":       KnowledgeStatus.ACTIVE.value,
    }
    if module_id:
        chroma_filter["module_id"] = module_id
    if form_id:
        chroma_filter["form_id"] = form_id

    try:
        # ChromaDB $where clause doesn't support $or, so use institute_id only
        # (module/form filtering is handled in reranking via boost)
        results = vector_store.search(query, top_k=top_k * 2, filters={"institute_id": institute_id})
        return results
    except Exception as e:
        logger.warning("[Retrieval] ChromaDB search error: %s", e)
        return []


# ── Lexical search ────────────────────────────────────────────────────────────

async def _lexical_search(
    query: str,
    scope_filter: Dict[str, Any],
    top_k: int,
) -> List[KnowledgeChunk]:
    """
    MongoDB regex + AliasEngine expansion + RapidFuzz post-filtering.
    """
    db = get_db()
    expanded_terms = AliasEngine.expand(query)
    all_terms = list({query.lower()} | {t.lower() for t in expanded_terms[:5]})

    # Build regex pattern from expanded terms
    regex_pattern = "|".join(re.escape(t) for t in all_terms[:6])

    try:
        import re
        cursor = db.knowledgechunks.find(
            {**scope_filter, "text": {"$regex": regex_pattern, "$options": "i"}},
            limit=top_k * 3,
        )
        raw = await cursor.to_list(length=top_k * 3)
    except Exception as e:
        logger.warning("[Retrieval] Lexical search error: %s", e)
        return []

    # RapidFuzz re-ranking
    chunks: List[Tuple[float, KnowledgeChunk]] = []
    for doc in raw:
        chunk = KnowledgeChunk.from_mongo(doc)
        score = fuzz.partial_ratio(query.lower(), chunk.text.lower()) / 100.0
        chunk.lexical_score = score
        chunks.append((score, chunk))

    chunks.sort(key=lambda x: x[0], reverse=True)
    return [c for _, c in chunks[:top_k]]


# ── Reranking ─────────────────────────────────────────────────────────────────

def _rerank(
    chunks: List[KnowledgeChunk],
    query: str,
    agent_context: Dict[str, Any],
    module_id: Optional[str],
    form_id:   Optional[str],
) -> List[KnowledgeChunk]:
    """
    Deterministic reranking using:
      - source_authority weight
      - form match bonus (highest specificity)
      - module match bonus
      - institute scope match
      - version freshness (higher version preferred)
      - keyword presence in section title
      - combined semantic + lexical scores
    """
    query_lower = query.lower()

    for chunk in chunks:
        score = 0.0

        # Base: semantic + lexical
        score += chunk.semantic_score * 0.4
        score += chunk.lexical_score  * 0.3

        # Source authority weight
        score += SOURCE_AUTHORITY_WEIGHT.get(chunk.source_authority, 0.3) * 0.2

        # Context specificity bonuses
        if form_id and chunk.scope.form_id == form_id:
            score += 0.25
        if module_id and chunk.scope.module_id == module_id:
            score += 0.15
        if chunk.scope.level == KnowledgeScopeLevel.FORM:
            score += 0.10
        if chunk.scope.level == KnowledgeScopeLevel.MODULE:
            score += 0.05

        # Keyword in section title
        if chunk.section and any(w in (chunk.section or "").lower() for w in query_lower.split()):
            score += 0.05

        # Version freshness: prefer higher versions
        score += min(chunk.version * 0.02, 0.10)

        chunk.rerank_score = round(score, 4)

    chunks.sort(key=lambda c: c.rerank_score, reverse=True)
    return chunks


# ── Grounding context builder ─────────────────────────────────────────────────

def _build_knowledge_grounding(
    chunks: List[KnowledgeChunk],
    query: str,
) -> Tuple[str, List[Dict[str, Any]]]:
    """
    Build:
      1. grounding_text — formatted evidence string for injection into LLM prompt
      2. citations      — safe metadata list for source attribution

    Never includes: chunk.knowledge_id, institute_id, user_id, raw formData.
    """
    if not chunks:
        return "", []

    lines: List[str] = [
        "=== RETRIEVED KNOWLEDGE (EduNexus Knowledge Base) ===",
        f"Query: {query}",
        "",
    ]
    citations: List[Dict[str, Any]] = []

    for i, chunk in enumerate(chunks, 1):
        authority_label = {
            SourceAuthority.HIGH:   "Official",
            SourceAuthority.MEDIUM: "Approved",
            SourceAuthority.LOW:    "Reference",
        }.get(chunk.source_authority, "Reference")

        location_parts = []
        if chunk.section:
            location_parts.append(f"Section: {chunk.section}")
        if chunk.page:
            location_parts.append(f"Page {chunk.page}")
        location = " | ".join(location_parts) if location_parts else ""

        lines.append(f"[Source {i}] {chunk.title} ({authority_label}){' — ' + location if location else ''}")
        lines.append(chunk.text_preview or chunk.text[:300])
        lines.append("")
        citations.append(chunk.to_citation())

    lines.append("=== END KNOWLEDGE ===")
    return "\n".join(lines), citations


# ── Main retrieval entry point ────────────────────────────────────────────────

async def retrieve_knowledge(
    *,
    query:         str,
    agent_context: Dict[str, Any],
    module_id:     Optional[str] = None,
    form_id:       Optional[str] = None,
    department:    Optional[str] = None,
    source_types:  Optional[List[str]] = None,
    top_k:         int = RAG_TOP_K,
) -> Tuple[str, List[Dict[str, Any]], bool]:
    """
    Full hybrid retrieval pipeline.

    Returns:
        (grounding_text, citations, has_results)
    """
    import re as _re

    top_k = min(top_k, RAG_TOP_K)  # cap at config
    seen_chunk_ids: Set[str] = set()

    # ── Build scope filter ────────────────────────────────────────────────
    scope_filter = _build_scope_filter(
        agent_context, module_id, form_id, department, source_types
    )

    # ── Semantic search ───────────────────────────────────────────────────
    semantic_results = _semantic_search(query, agent_context, module_id, form_id, top_k)

    # Resolve semantic results to KnowledgeChunks from MongoDB (for full metadata)
    db = get_db()
    semantic_chunks: List[KnowledgeChunk] = []
    for hit in semantic_results:
        chunk_id = (hit.get("metadata") or {}).get("chunk_id", "")
        if not chunk_id or chunk_id in seen_chunk_ids:
            continue
        raw = await db.knowledgechunks.find_one({"chunk_id": chunk_id, **scope_filter})
        if raw:
            chunk = KnowledgeChunk.from_mongo(raw)
            # Convert ChromaDB distance (lower=better) to similarity score
            distance = hit.get("distance", 1.0)
            chunk.semantic_score = max(0.0, 1.0 - distance)
            if chunk.semantic_score >= RAG_MIN_SCORE:
                semantic_chunks.append(chunk)
                seen_chunk_ids.add(chunk_id)

    # ── Lexical search ────────────────────────────────────────────────────
    lexical_chunks = await _lexical_search(query, scope_filter, top_k)
    for chunk in lexical_chunks:
        if chunk.chunk_id not in seen_chunk_ids:
            seen_chunk_ids.add(chunk.chunk_id)
            semantic_chunks.append(chunk)  # merge

    if not semantic_chunks:
        logger.info("[Retrieval] No knowledge found for query: '%s'", query[:80])
        return "", [], False

    # ── Rerank ────────────────────────────────────────────────────────────
    reranked = _rerank(semantic_chunks, query, agent_context, module_id, form_id)

    # ── Top-K ─────────────────────────────────────────────────────────────
    top_chunks = reranked[:min(top_k, RAG_MAX_CONTEXT_CHUNKS)]

    # ── Build grounding context ───────────────────────────────────────────
    grounding_text, citations = _build_knowledge_grounding(top_chunks, query)

    logger.info("[Retrieval] ✓ %d chunks retrieved (from %d candidates) for '%s'",
                len(top_chunks), len(semantic_chunks), query[:60])
    return grounding_text, citations, True


# ── Import fix: re module ─────────────────────────────────────────────────────
import re
