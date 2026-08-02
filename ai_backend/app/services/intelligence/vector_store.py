"""
VectorStore — Phase 6: Persistent ChromaDB
============================================
Upgraded from in-memory to file-based persistent ChromaDB.
Data survives server restarts.

Configuration:
  CHROMA_PERSIST_PATH (env var) — path where ChromaDB stores its data.
  Defaults to ./chroma_data relative to the working directory.
"""

import logging
import os
from typing import List, Dict, Any, Optional

logger = logging.getLogger("ai_backend.intelligence.vector_store")

CHROMA_PERSIST_PATH = os.environ.get("CHROMA_PERSIST_PATH", "./chroma_data")

try:
    import chromadb
    from chromadb.config import Settings as ChromaSettings
    HAS_CHROMA = True
except ImportError:
    HAS_CHROMA = False
    logger.warning("chromadb not installed. VectorStore will use MongoDB keyword fallback.")


class VectorStore:
    """Abstraction layer for semantic search using persistent ChromaDB."""

    COLLECTION_NAME = "edunexus_knowledge"

    def __init__(self):
        self.client     = None
        self.collection = None

        if not HAS_CHROMA:
            return

        try:
            os.makedirs(CHROMA_PERSIST_PATH, exist_ok=True)
            self.client = chromadb.PersistentClient(path=CHROMA_PERSIST_PATH)
            self.collection = self.client.get_or_create_collection(
                name=self.COLLECTION_NAME,
                metadata={"hnsw:space": "cosine"},
            )
            logger.info(
                f"ChromaDB initialized (persistent) at '{CHROMA_PERSIST_PATH}'. "
                f"Collection '{self.COLLECTION_NAME}' has "
                f"{self.collection.count()} document(s)."
            )
        except Exception as e:
            logger.error(f"Failed to initialize persistent ChromaDB: {e}")
            self.client     = None
            self.collection = None

    def is_available(self) -> bool:
        return self.client is not None and self.collection is not None

    # ── Write Operations ──────────────────────────────────────────────────────

    def index(self, doc_id: str, text: str, metadata: Dict[str, Any] = None):
        if not self.is_available():
            return
        try:
            # ChromaDB requires string metadata values
            safe_meta = {k: str(v) for k, v in (metadata or {}).items()}
            existing  = self.collection.get(ids=[doc_id])
            if existing and existing.get("ids"):
                # Update existing document
                self.collection.update(
                    documents=[text],
                    metadatas=[safe_meta],
                    ids=[doc_id],
                )
            else:
                self.collection.add(
                    documents=[text],
                    metadatas=[safe_meta],
                    ids=[doc_id],
                )
        except Exception as e:
            logger.error(f"VectorStore index error for {doc_id}: {e}")

    def index_batch(
        self,
        doc_ids: List[str],
        texts: List[str],
        metadatas: Optional[List[Dict[str, Any]]] = None,
    ):
        if not self.is_available():
            return
        try:
            safe_metas = [
                {k: str(v) for k, v in (m or {}).items()}
                for m in (metadatas or [{} for _ in doc_ids])
            ]
            self.collection.add(
                documents=texts,
                metadatas=safe_metas,
                ids=doc_ids,
            )
        except Exception as e:
            logger.error(f"VectorStore index_batch error: {e}")

    # ── Read Operations ───────────────────────────────────────────────────────

    def search(
        self,
        query: str,
        top_k: int = 10,
        filters: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        if not self.is_available():
            return []
        try:
            where_clause = {k: str(v) for k, v in filters.items()} if filters else None
            results = self.collection.query(
                query_texts=[query],
                n_results=min(top_k, max(1, self.collection.count())),
                where=where_clause,
            )
            matches: List[Dict[str, Any]] = []
            if results.get("ids") and len(results["ids"]) > 0:
                for i in range(len(results["ids"][0])):
                    matches.append({
                        "id":       results["ids"][0][i],
                        "text":     results["documents"][0][i],
                        "metadata": results["metadatas"][0][i],
                        "distance": results["distances"][0][i],
                    })
            return matches
        except Exception as e:
            logger.error(f"VectorStore search error: {e}")
            return []

    # ── Delete Operations ─────────────────────────────────────────────────────

    def delete(self, doc_id: str):
        if not self.is_available():
            return
        try:
            self.collection.delete(ids=[doc_id])
        except Exception as e:
            logger.error(f"VectorStore delete error: {e}")

    def delete_by_prefix(self, prefix: str):
        """Delete all documents whose ID starts with a given prefix."""
        if not self.is_available():
            return
        try:
            all_ids = self.collection.get()["ids"]
            ids_to_delete = [i for i in all_ids if i.startswith(prefix)]
            if ids_to_delete:
                self.collection.delete(ids=ids_to_delete)
        except Exception as e:
            logger.error(f"VectorStore delete_by_prefix error: {e}")

    # ── Stats ─────────────────────────────────────────────────────────────────

    def count(self) -> int:
        if not self.is_available():
            return 0
        try:
            return self.collection.count()
        except Exception:
            return 0


# Singleton instance
vector_store = VectorStore()
