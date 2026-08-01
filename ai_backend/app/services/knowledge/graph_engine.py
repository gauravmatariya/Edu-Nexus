"""
InstitutionalGraphEngine — MongoDB-Backed Persistent Knowledge Graph
======================================================================
Phase 5: Replaces the previous in-memory adjacency list with a fully
persistent, MongoDB-backed entity/edge store.

Entity Types (8):
  module | field | document | department | faculty | student |
  research_activity | accreditation_criterion

Relationship Types (12):
  belongs_to | generated_from | equivalent_to | supersedes |
  referenced_by | validated_by | co_occurs_with | requires |
  contradicts | approved_by | deprecated_by | version_of

Collections:
  inst_knowledge_graph      — entity documents
  inst_knowledge_graph_edges — edge documents (separate for efficient traversal)

Privacy: every document is scoped by instituteId. Cross-institution
queries are structurally impossible.
"""

import logging
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Any, Optional, Set
from collections import deque

logger = logging.getLogger("ai_backend.knowledge.graph")

# ── Enumerations ───────────────────────────────────────────────────────────────

ENTITY_TYPES: Set[str] = {
    "module", "field", "document", "department",
    "faculty", "student", "research_activity", "accreditation_criterion",
}

RELATIONSHIP_TYPES: Set[str] = {
    "belongs_to", "generated_from", "equivalent_to", "supersedes",
    "referenced_by", "validated_by", "co_occurs_with", "requires",
    "contradicts", "approved_by", "deprecated_by", "version_of",
}


# ── Index Bootstrap ────────────────────────────────────────────────────────────

async def ensure_graph_indexes(db) -> None:
    """Create MongoDB indexes for the graph collections on first startup."""
    await db.inst_knowledge_graph.create_index(
        [("instituteId", 1), ("entityId", 1)], unique=True, background=True
    )
    await db.inst_knowledge_graph.create_index(
        [("instituteId", 1), ("entityType", 1)], background=True
    )
    await db.inst_knowledge_graph.create_index(
        [("instituteId", 1), ("updatedAt", -1)], background=True
    )
    await db.inst_knowledge_graph_edges.create_index(
        [("instituteId", 1), ("sourceId", 1), ("targetId", 1), ("relationshipType", 1)],
        unique=True, background=True
    )
    await db.inst_knowledge_graph_edges.create_index(
        [("instituteId", 1), ("targetId", 1)], background=True
    )
    logger.info("Knowledge graph indexes ensured.")


# ── InstitutionalGraphEngine ──────────────────────────────────────────────────

class InstitutionalGraphEngine:
    """
    Persistent, institute-scoped knowledge graph stored in MongoDB.

    All write methods are async and idempotent. The engine can be used
    as a singleton (see `graph_engine` at the bottom of this file) or
    instantiated per-request.
    """

    # ── Entity Operations ──────────────────────────────────────────────────

    async def upsert_entity(
        self,
        db,
        institute_id: str,
        entity_type: str,
        entity_id: str,
        metadata: Dict[str, Any],
        actor_id: str = "system",
    ) -> Dict[str, Any]:
        """
        Insert or update an entity node in the knowledge graph.
        Returns the upserted document.
        """
        if entity_type not in ENTITY_TYPES:
            raise ValueError(f"Unknown entity type '{entity_type}'. Valid: {ENTITY_TYPES}")

        now = datetime.now(timezone.utc)
        doc = {
            "instituteId": institute_id,
            "entityId": entity_id,
            "entityType": entity_type,
            "metadata": metadata,
            "updatedAt": now,
            "updatedBy": actor_id,
        }
        await db.inst_knowledge_graph.update_one(
            {"instituteId": institute_id, "entityId": entity_id},
            {"$set": doc, "$setOnInsert": {"createdAt": now}},
            upsert=True,
        )
        logger.debug(f"Graph: upserted {entity_type} entity '{entity_id}' for {institute_id}")
        return doc

    async def get_entity(
        self, db, institute_id: str, entity_id: str
    ) -> Optional[Dict[str, Any]]:
        return await db.inst_knowledge_graph.find_one(
            {"instituteId": institute_id, "entityId": entity_id},
            {"_id": 0},
        )

    async def delete_entity(
        self, db, institute_id: str, entity_id: str, actor_id: str = "system"
    ) -> int:
        """Soft-delete: marks entity as deprecated rather than removing it."""
        result = await db.inst_knowledge_graph.update_one(
            {"instituteId": institute_id, "entityId": entity_id},
            {"$set": {"deprecated": True, "deprecatedAt": datetime.now(timezone.utc), "deprecatedBy": actor_id}},
        )
        return result.modified_count

    async def list_entities(
        self,
        db,
        institute_id: str,
        entity_type: Optional[str] = None,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        filt: Dict[str, Any] = {"instituteId": institute_id, "deprecated": {"$ne": True}}
        if entity_type:
            filt["entityType"] = entity_type
        cursor = db.inst_knowledge_graph.find(filt, {"_id": 0}).limit(limit)
        return await cursor.to_list(length=limit)

    # ── Edge Operations ────────────────────────────────────────────────────

    async def add_edge(
        self,
        db,
        institute_id: str,
        source_id: str,
        target_id: str,
        relationship_type: str,
        weight: float = 1.0,
        evidence: Optional[str] = None,
        actor_id: str = "system",
    ) -> Dict[str, Any]:
        """
        Add or update a directional edge between two entities.
        Weight should be in [0.0, 1.0]. Evidence is a human-readable rationale.
        """
        if relationship_type not in RELATIONSHIP_TYPES:
            raise ValueError(f"Unknown relationship '{relationship_type}'. Valid: {RELATIONSHIP_TYPES}")

        now = datetime.now(timezone.utc)
        edge = {
            "instituteId": institute_id,
            "sourceId": source_id,
            "targetId": target_id,
            "relationshipType": relationship_type,
            "weight": float(weight),
            "evidence": evidence or "",
            "updatedAt": now,
            "updatedBy": actor_id,
        }
        await db.inst_knowledge_graph_edges.update_one(
            {
                "instituteId": institute_id,
                "sourceId": source_id,
                "targetId": target_id,
                "relationshipType": relationship_type,
            },
            {"$set": edge, "$setOnInsert": {"createdAt": now}},
            upsert=True,
        )
        logger.debug(f"Graph: edge {source_id} --[{relationship_type}]--> {target_id}")
        return edge

    async def remove_edge(
        self,
        db,
        institute_id: str,
        source_id: str,
        target_id: str,
        relationship_type: str,
    ) -> int:
        result = await db.inst_knowledge_graph_edges.delete_one({
            "instituteId": institute_id,
            "sourceId": source_id,
            "targetId": target_id,
            "relationshipType": relationship_type,
        })
        return result.deleted_count

    # ── Graph Traversal ────────────────────────────────────────────────────

    async def query_neighbors(
        self,
        db,
        institute_id: str,
        entity_id: str,
        depth: int = 2,
        rel_types: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        BFS traversal up to `depth` hops from `entity_id`.
        Returns { nodes: [...], edges: [...] }.
        """
        visited_nodes: Set[str] = set()
        collected_edges: List[Dict] = []
        queue: deque = deque([(entity_id, 0)])
        visited_nodes.add(entity_id)

        while queue:
            current_id, current_depth = queue.popleft()
            if current_depth >= depth:
                continue

            edge_filter: Dict[str, Any] = {
                "instituteId": institute_id,
                "sourceId": current_id,
            }
            if rel_types:
                edge_filter["relationshipType"] = {"$in": rel_types}

            cursor = db.inst_knowledge_graph_edges.find(edge_filter, {"_id": 0})
            edges = await cursor.to_list(length=500)

            for edge in edges:
                collected_edges.append(edge)
                target = edge["targetId"]
                if target not in visited_nodes:
                    visited_nodes.add(target)
                    queue.append((target, current_depth + 1))

        # Fetch all visited node documents in one query
        cursor = db.inst_knowledge_graph.find(
            {"instituteId": institute_id, "entityId": {"$in": list(visited_nodes)}},
            {"_id": 0},
        )
        nodes = await cursor.to_list(length=len(visited_nodes))

        return {"nodes": nodes, "edges": collected_edges}

    async def find_path(
        self,
        db,
        institute_id: str,
        source_id: str,
        target_id: str,
        max_depth: int = 5,
    ) -> Optional[List[str]]:
        """
        BFS shortest-path search between source_id and target_id.
        Returns the list of entity IDs forming the path, or None if not reachable.
        """
        if source_id == target_id:
            return [source_id]

        queue: deque = deque([[source_id]])
        visited: Set[str] = {source_id}

        while queue:
            path = queue.popleft()
            if len(path) > max_depth:
                break
            current = path[-1]

            cursor = db.inst_knowledge_graph_edges.find(
                {"instituteId": institute_id, "sourceId": current},
                {"_id": 0, "targetId": 1},
            )
            edges = await cursor.to_list(length=500)

            for edge in edges:
                neighbor = edge["targetId"]
                new_path = path + [neighbor]
                if neighbor == target_id:
                    return new_path
                if neighbor not in visited:
                    visited.add(neighbor)
                    queue.append(new_path)

        return None

    async def find_equivalent_entities(
        self, db, institute_id: str, entity_id: str
    ) -> List[Dict[str, Any]]:
        """Returns all entities linked via `equivalent_to` relationship."""
        cursor = db.inst_knowledge_graph_edges.find(
            {
                "instituteId": institute_id,
                "sourceId": entity_id,
                "relationshipType": "equivalent_to",
            },
            {"_id": 0, "targetId": 1, "weight": 1, "evidence": 1},
        )
        edges = await cursor.to_list(length=100)

        result = []
        for edge in edges:
            entity = await self.get_entity(db, institute_id, edge["targetId"])
            if entity:
                result.append({**entity, "equivalence_weight": edge["weight"], "evidence": edge["evidence"]})
        return result

    async def export_subgraph(
        self,
        db,
        institute_id: str,
        entity_ids: List[str],
    ) -> Dict[str, Any]:
        """Export a subgraph containing the specified entities and all edges between them."""
        id_set = set(entity_ids)
        cursor = db.inst_knowledge_graph.find(
            {"instituteId": institute_id, "entityId": {"$in": entity_ids}},
            {"_id": 0},
        )
        nodes = await cursor.to_list(length=len(entity_ids))

        cursor = db.inst_knowledge_graph_edges.find(
            {
                "instituteId": institute_id,
                "sourceId": {"$in": entity_ids},
                "targetId": {"$in": entity_ids},
            },
            {"_id": 0},
        )
        edges = await cursor.to_list(length=5000)
        return {"nodes": nodes, "edges": edges}

    # ── Graph-level Statistics ─────────────────────────────────────────────

    async def graph_stats(self, db, institute_id: str) -> Dict[str, Any]:
        node_count = await db.inst_knowledge_graph.count_documents(
            {"instituteId": institute_id, "deprecated": {"$ne": True}}
        )
        edge_count = await db.inst_knowledge_graph_edges.count_documents(
            {"instituteId": institute_id}
        )
        # Entity type breakdown
        pipeline = [
            {"$match": {"instituteId": institute_id, "deprecated": {"$ne": True}}},
            {"$group": {"_id": "$entityType", "count": {"$sum": 1}}},
        ]
        type_counts_raw = await db.inst_knowledge_graph.aggregate(pipeline).to_list(length=20)
        type_counts = {r["_id"]: r["count"] for r in type_counts_raw}

        return {
            "total_entities": node_count,
            "total_edges": edge_count,
            "entity_type_breakdown": type_counts,
        }

    # ── Legacy: build from knowledge records (backwards compat) ───────────

    async def build_from_records(self, db, institute_id: str, records: List[Dict[str, Any]]):
        """
        Populate the graph from existing knowledgerecords documents.
        Called during startup to seed the graph for active institutions.
        """
        for rec in records:
            entity_id = str(rec.get("_id", rec.get("id", "")))
            if not entity_id:
                continue

            standard_key = rec.get("standardKey", "field")
            entity_type = _infer_entity_type(standard_key)

            await self.upsert_entity(
                db=db,
                institute_id=institute_id,
                entity_type=entity_type,
                entity_id=entity_id,
                metadata={
                    "standardKey": standard_key,
                    "value": rec.get("value"),
                    "fieldLabel": rec.get("fieldLabel"),
                    "moduleId": rec.get("moduleId"),
                    "source": "knowledge_record_migration",
                },
            )

            # Legacy parent relationship
            parent_id = rec.get("relationships", {}).get("parent_id")
            if parent_id:
                await self.add_edge(
                    db=db,
                    institute_id=institute_id,
                    source_id=entity_id,
                    target_id=parent_id,
                    relationship_type="belongs_to",
                )

            # Phase 5 rich semantic edges from `edges` array
            for edge in rec.get("edges", []):
                target_id = edge.get("targetId")
                rel_type = edge.get("relationshipType", "co_occurs_with")
                if target_id and rel_type in RELATIONSHIP_TYPES:
                    await self.add_edge(
                        db=db,
                        institute_id=institute_id,
                        source_id=entity_id,
                        target_id=target_id,
                        relationship_type=rel_type,
                        weight=float(edge.get("weight", 1.0)),
                        evidence=edge.get("evidence", ""),
                    )

        logger.info(f"Graph seeded for institute '{institute_id}' from {len(records)} records.")


# ── Helpers ────────────────────────────────────────────────────────────────────

def _infer_entity_type(standard_key: str) -> str:
    """Heuristically infer entity type from the standard_key."""
    key = standard_key.lower()
    if any(w in key for w in ["faculty", "professor", "lecturer", "staff"]):
        return "faculty"
    if any(w in key for w in ["student", "roll", "enrollment"]):
        return "student"
    if any(w in key for w in ["department", "dept", "division"]):
        return "department"
    if any(w in key for w in ["research", "grant", "patent", "publication"]):
        return "research_activity"
    if any(w in key for w in ["naac", "nba", "abet", "accreditation", "criterion"]):
        return "accreditation_criterion"
    if any(w in key for w in ["module", "form", "template"]):
        return "module"
    return "field"


# ── Legacy rebuild helper (called from knowledge route) ───────────────────────

async def rebuild_graph(db, institute_id: str):
    """Full rebuild: fetches all knowledge records for institute and re-populates graph."""
    engine = InstitutionalGraphEngine()
    cursor = db.knowledgerecords.find(
        {"instituteId": institute_id, "status": "active"},
        {"_id": 1, "standardKey": 1, "value": 1, "fieldLabel": 1,
         "moduleId": 1, "relationships": 1, "edges": 1},
    )
    records = await cursor.to_list(length=None)
    for r in records:
        r["id"] = str(r.pop("_id"))
    await engine.build_from_records(db, institute_id, records)
    return {"rebuilt": len(records)}


# ── Singleton ──────────────────────────────────────────────────────────────────
graph_engine = InstitutionalGraphEngine()
