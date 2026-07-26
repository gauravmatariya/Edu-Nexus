"""
InstitutionalGraphEngine — Hierarchical Knowledge Relationship Graph
=====================================================================
Builds and queries a directed relational graph representing the
institutional hierarchy:
  Institution → Department → Program → Semester → Subject → Faculty → Student

The graph is built from `knowledgerecords` documents that carry a
`relationship` metadata field. It is stored as a lightweight dict-based
adjacency list (no external graph library required).
"""

import logging
from typing import Dict, List, Any, Optional
from collections import defaultdict, deque

logger = logging.getLogger("ai_backend.knowledge.graph")


class InstitutionalGraphEngine:
    """
    Builds and queries a directed acyclic graph (DAG) from knowledge records
    that carry relationship metadata. Supports BFS/DFS traversal and
    ancestor/descendant queries.
    """

    def __init__(self):
        # adjacency list: node_id → list of child node_ids (for legacy hierarchy)
        self._children: Dict[str, List[str]] = defaultdict(list)
        # parent map: node_id → parent node_id
        self._parents: Dict[str, str] = {}
        # semantic edges: node_id -> list of dict {target_id, relationship_type, weight}
        self._semantic_edges: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        # node data: node_id → record metadata
        self._nodes: Dict[str, Dict[str, Any]] = {}

    def build_from_records(self, records: List[Dict[str, Any]]):
        """
        Populates the graph from a list of knowledge records.
        Records can contain `relationships.parent_id` (legacy) or `edges` array (semantic graph).
        """
        for rec in records:
            node_id = str(rec.get("_id", rec.get("id", "")))
            if not node_id:
                continue
            self._nodes[node_id] = rec

            # Legacy hierarchical relationships
            parent_id = rec.get("relationships", {}).get("parent_id")
            if parent_id:
                self._children[parent_id].append(node_id)
                self._parents[node_id] = parent_id
            
            # Phase 5: Rich Semantic Edges
            edges = rec.get("edges", [])
            for edge in edges:
                target_id = edge.get("targetId")
                if target_id:
                    self._semantic_edges[node_id].append({
                        "target_id": target_id,
                        "type": edge.get("relationshipType", "related_to"),
                        "weight": float(edge.get("weight", 1.0))
                    })

        logger.info(f"InstitutionalGraph: built with {len(self._nodes)} nodes and {sum(len(e) for e in self._semantic_edges.values())} semantic edges.")

    def get_semantic_neighbors(self, node_id: str, rel_type: Optional[str] = None) -> List[Dict[str, Any]]:
        """Returns neighboring nodes connected via semantic edges, optionally filtered by relationship type."""
        neighbors = []
        edges = self._semantic_edges.get(node_id, [])
        for edge in edges:
            if rel_type and edge["type"] != rel_type:
                continue
            target_id = edge["target_id"]
            if target_id in self._nodes:
                neighbors.append({
                    "node": self._nodes[target_id],
                    "relationship_type": edge["type"],
                    "weight": edge["weight"]
                })
        return neighbors

    def get_children(self, node_id: str) -> List[Dict[str, Any]]:
        """Returns direct children of a given node."""
        return [
            self._nodes[cid]
            for cid in self._children.get(node_id, [])
            if cid in self._nodes
        ]

    def get_ancestors(self, node_id: str) -> List[Dict[str, Any]]:
        """Returns all ancestors of a node, walking up the parent chain."""
        ancestors = []
        current = node_id
        visited = set()
        while current in self._parents and current not in visited:
            visited.add(current)
            current = self._parents[current]
            if current in self._nodes:
                ancestors.append(self._nodes[current])
        return ancestors

    def get_subtree(self, node_id: str) -> List[Dict[str, Any]]:
        """Returns all descendants of a node via BFS."""
        result = []
        queue = deque([node_id])
        visited = set()
        while queue:
            nid = queue.popleft()
            if nid in visited:
                continue
            visited.add(nid)
            if nid != node_id and nid in self._nodes:
                result.append(self._nodes[nid])
            for child_id in self._children.get(nid, []):
                queue.append(child_id)
        return result

    def to_dict(self, root_id: str) -> Dict[str, Any]:
        """Serialises the subtree rooted at root_id for API responses."""
        node = self._nodes.get(root_id, {})
        return {
            "id": root_id,
            "data": node,
            "children": [self.to_dict(cid) for cid in self._children.get(root_id, [])],
            "semantic_edges": self._semantic_edges.get(root_id, [])
        }

    def find_roots(self) -> List[str]:
        """Returns node IDs that have no parent (root institutions)."""
        all_nodes = set(self._nodes.keys())
        non_roots = set(self._parents.keys())
        return list(all_nodes - non_roots)


# Module-level singleton — rebuilt when knowledge records are refreshed
_graph_instance: Optional[InstitutionalGraphEngine] = None


def get_graph() -> InstitutionalGraphEngine:
    global _graph_instance
    if _graph_instance is None:
        _graph_instance = InstitutionalGraphEngine()
    return _graph_instance


def rebuild_graph(records: List[Dict[str, Any]]):
    """Rebuilds the global graph from a fresh set of records."""
    global _graph_instance
    _graph_instance = InstitutionalGraphEngine()
    _graph_instance.build_from_records(records)
    return _graph_instance
