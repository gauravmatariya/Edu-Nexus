"""
SemanticSearchService — Phase 6
==================================
Full semantic search pipeline for institutional knowledge discovery.

Pipeline:
  1. LLM expands user query to academic synonyms and related terms
  2. Expanded terms query persistent ChromaDB vector store
  3. Results are reranked by relevance metadata (category, department, date)
  4. Falls back to MongoDB $text search if ChromaDB unavailable

Indexing:
  - Called by IntelligenceOrchestrator on every document/module/record event
  - Each document is chunked and embedded with category + institute metadata
  - ChromaDB persisted to configurable path (CHROMA_PERSIST_PATH in settings)

Usage:
  results = await SemanticSearchService.search(query, institute_id, role, limit)
"""

import logging
import json
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone

from app.db.connection import get_db
from app.services.ai.manager import ai_manager
from app.services.intelligence.vector_store import vector_store

logger = logging.getLogger("ai_backend.intelligence.semantic_search")

# ── Query expansion prompt ────────────────────────────────────────────────────
QUERY_EXPANSION_PROMPT = """You are an academic institutional search assistant.
Expand the following search query into a comprehensive list of related academic terms, 
synonyms, and related concepts that would help find relevant institutional documents.

Query: {query}
Institution context: Higher education accreditation, NAAC, NIRF, NBA frameworks.

Return a JSON object with:
{{
  "expanded_terms": ["term1", "term2", ...],  // 5-10 specific academic synonyms
  "semantic_concepts": ["concept1", ...],      // 3-5 broader concepts
  "naac_criteria": ["criterion"]               // relevant NAAC criteria if applicable
}}

Keep terms concise and academically precise."""


class SemanticSearchService:
    """AI-powered semantic search over institutional knowledge."""

    # ─────────────────────────────────────────────────────────────────────────
    # Index Operations
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def index_document(
        doc_id: str,
        text: str,
        metadata: Dict[str, Any],
        institute_id: str,
    ) -> None:
        """Index a document chunk into the vector store."""
        if not vector_store.is_available():
            return
        try:
            meta = {**metadata, "institute_id": institute_id, "indexed_at": datetime.now(timezone.utc).isoformat()}
            vector_store.index(doc_id, text[:2000], meta)  # Truncate to token limit
        except Exception as e:
            logger.warning(f"Failed to index document {doc_id}: {e}")

    @staticmethod
    async def index_module(module: Dict[str, Any], institute_id: str) -> None:
        """Index a module's searchable content."""
        doc_id = f"module:{str(module.get('_id', module.get('moduleId', '')))}"
        text_parts = [
            module.get("name", ""),
            module.get("category", ""),
            module.get("subCategory", ""),
            module.get("description", ""),
            " ".join([str(v) for v in (module.get("formData") or {}).values() if v]),
        ]
        text = " ".join(filter(None, text_parts))
        metadata = {
            "type": "module",
            "name": module.get("name", ""),
            "category": module.get("category", ""),
            "department": module.get("department", ""),
            "status": module.get("status", ""),
        }
        await SemanticSearchService.index_document(doc_id, text, metadata, institute_id)

    @staticmethod
    async def index_knowledge_record(record: Dict[str, Any], institute_id: str) -> None:
        """Index a knowledge record."""
        doc_id = f"record:{str(record.get('_id', ''))}"
        text = f"{record.get('standardKey', '')} {record.get('value', '')} {record.get('label', '')}"
        metadata = {
            "type": "knowledge_record",
            "key": record.get("standardKey", ""),
            "department": record.get("department", ""),
            "category": record.get("category", ""),
        }
        await SemanticSearchService.index_document(doc_id, text, metadata, institute_id)

    @staticmethod
    async def index_source_document(doc: Dict[str, Any], institute_id: str) -> None:
        """Index a source document's extracted text."""
        doc_id = f"source:{str(doc.get('_id', ''))}"
        text_parts = [
            doc.get("fileName", ""),
            doc.get("category", ""),
            doc.get("extractedText", "")[:1000],
            doc.get("summary", ""),
        ]
        text = " ".join(filter(None, text_parts))
        metadata = {
            "type": "source_document",
            "name": doc.get("fileName", ""),
            "category": doc.get("category", ""),
            "department": doc.get("department", ""),
            "uploaded_at": str(doc.get("uploadedAt", "")),
        }
        await SemanticSearchService.index_document(doc_id, text, metadata, institute_id)

    # ─────────────────────────────────────────────────────────────────────────
    # Search
    # ─────────────────────────────────────────────────────────────────────────

    @staticmethod
    async def search(
        query: str,
        institute_id: str,
        role: str = "admin",
        limit: int = 10,
        filters: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Performs semantic search with LLM query expansion.

        Returns:
            {
                "query": str,
                "expanded_terms": [...],
                "results": [
                    {
                        "id": str,
                        "type": str,
                        "name": str,
                        "snippet": str,
                        "score": float,
                        "metadata": {...},
                        "relevance_explanation": str,
                    }
                ],
                "total": int,
                "search_method": "semantic" | "keyword_fallback",
            }
        """
        expanded_terms: List[str] = []
        expanded_concepts: List[str] = []

        # Step 1: LLM query expansion
        try:
            expansion_prompt = QUERY_EXPANSION_PROMPT.format(query=query)
            expansion_json = await ai_manager.chat_completion(
                system_prompt=expansion_prompt,
                user_message="Expand the query.",
                options={"response_format": {"type": "json_object"}},
            )
            expansion = json.loads(expansion_json)
            expanded_terms    = expansion.get("expanded_terms", [])
            expanded_concepts = expansion.get("semantic_concepts", [])
        except Exception as e:
            logger.warning(f"Query expansion failed, using raw query: {e}")
            expanded_terms = query.split()

        # Build enriched query string
        all_terms     = [query] + expanded_terms[:5] + expanded_concepts[:3]
        enriched_query = " ".join(all_terms)

        # Step 2: Vector search
        search_method = "semantic"
        raw_results: List[Dict[str, Any]] = []

        if vector_store.is_available():
            try:
                chroma_filters = {"institute_id": institute_id}
                if filters and filters.get("type"):
                    chroma_filters["type"] = filters["type"]
                raw_results = vector_store.search(enriched_query, top_k=limit, filters=chroma_filters)
            except Exception as e:
                logger.warning(f"Vector search failed, falling back to MongoDB: {e}")
                raw_results = []

        # Step 3: MongoDB fallback if vector store unavailable or empty
        if not raw_results:
            search_method = "keyword_fallback"
            raw_results = await SemanticSearchService._mongodb_fallback_search(
                query=enriched_query,
                institute_id=institute_id,
                limit=limit,
            )

        # Step 4: Format and enrich results
        results = []
        for r in raw_results:
            meta = r.get("metadata", {})
            result = {
                "id": r.get("id", ""),
                "type": meta.get("type", "unknown"),
                "name": meta.get("name", meta.get("key", "")),
                "snippet": (r.get("text", "") or r.get("value", ""))[:200],
                "score": round(1 - (r.get("distance", 0.5) or 0.5), 3),
                "metadata": meta,
                "relevance_explanation": SemanticSearchService._explain_relevance(
                    query, meta, expanded_terms
                ),
            }
            results.append(result)

        return {
            "query": query,
            "expanded_terms": expanded_terms,
            "semantic_concepts": expanded_concepts,
            "results": results,
            "total": len(results),
            "search_method": search_method,
        }

    @staticmethod
    async def _mongodb_fallback_search(
        query: str, institute_id: str, limit: int
    ) -> List[Dict[str, Any]]:
        """Fallback to MongoDB text search across multiple collections."""
        db     = get_db()
        results: List[Dict[str, Any]] = []
        terms  = query.split()[:10]
        regex  = "|".join(terms[:5])

        # Search modules
        try:
            cursor = db.modules.find(
                {"instituteId": institute_id, "$or": [
                    {"name": {"$regex": regex, "$options": "i"}},
                    {"category": {"$regex": regex, "$options": "i"}},
                    {"description": {"$regex": regex, "$options": "i"}},
                ]},
                {"name": 1, "category": 1, "department": 1, "status": 1}
            ).limit(limit // 2)
            async for doc in cursor:
                results.append({
                    "id": f"module:{str(doc['_id'])}",
                    "text": f"{doc.get('name', '')} {doc.get('category', '')}",
                    "metadata": {"type": "module", "name": doc.get("name", ""), "category": doc.get("category", ""), "department": doc.get("department", "")},
                    "distance": 0.5,
                })
        except Exception:
            pass

        # Search knowledge records
        try:
            cursor = db.knowledgerecords.find(
                {"instituteId": institute_id, "status": "active", "$or": [
                    {"standardKey": {"$regex": regex, "$options": "i"}},
                    {"value": {"$regex": regex, "$options": "i"}},
                ]},
                {"standardKey": 1, "value": 1, "department": 1}
            ).limit(limit // 2)
            async for doc in cursor:
                results.append({
                    "id": f"record:{str(doc['_id'])}",
                    "text": f"{doc.get('standardKey', '')} {doc.get('value', '')}",
                    "metadata": {"type": "knowledge_record", "key": doc.get("standardKey", ""), "department": doc.get("department", "")},
                    "distance": 0.5,
                })
        except Exception:
            pass

        return results[:limit]

    @staticmethod
    def _explain_relevance(
        query: str, metadata: Dict[str, Any], expanded_terms: List[str]
    ) -> str:
        """Generates a human-readable explanation for why a result is relevant."""
        result_type = metadata.get("type", "record")
        name        = metadata.get("name", metadata.get("key", "this item"))
        dept        = metadata.get("department", "")

        explanation = f"Matched '{name}'"
        if dept:
            explanation += f" from the {dept} department"

        matching_terms = [t for t in expanded_terms if t.lower() in name.lower()]
        if matching_terms:
            explanation += f" (related to: {', '.join(matching_terms[:3])})"
        elif result_type == "module":
            explanation += " (module content matches your search intent)"
        elif result_type == "knowledge_record":
            explanation += " (data record semantically related to your query)"
        elif result_type == "source_document":
            explanation += " (source document contains relevant content)"

        return explanation
