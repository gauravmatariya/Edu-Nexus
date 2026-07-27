import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger("ai_backend.intelligence.vector_store")

try:
    import chromadb
    from chromadb.config import Settings
    HAS_CHROMA = True
except ImportError:
    HAS_CHROMA = False
    logger.warning("chromadb is not installed. VectorStore will use fallback mechanisms.")

class VectorStore:
    """Abstraction layer for semantic search using ChromaDB."""

    def __init__(self):
        self.client = None
        self.collection = None
        if HAS_CHROMA:
            try:
                # Use in-memory for MVP, can be changed to persistent later
                self.client = chromadb.Client(Settings(is_persistent=False))
                self.collection = self.client.get_or_create_collection("edunexus_knowledge")
            except Exception as e:
                logger.error(f"Failed to initialize ChromaDB: {e}")
                self.client = None

    def is_available(self) -> bool:
        return self.client is not None

    def index(self, doc_id: str, text: str, metadata: Dict[str, Any] = None):
        if not self.is_available():
            return
            
        try:
            self.collection.add(
                documents=[text],
                metadatas=[metadata] if metadata else [{}],
                ids=[doc_id]
            )
        except Exception as e:
            logger.error(f"VectorStore index error: {e}")

    def index_batch(self, doc_ids: List[str], texts: List[str], metadatas: List[Dict[str, Any]] = None):
        if not self.is_available():
            return

        try:
            if not metadatas:
                metadatas = [{} for _ in doc_ids]
            self.collection.add(
                documents=texts,
                metadatas=metadatas,
                ids=doc_ids
            )
        except Exception as e:
            logger.error(f"VectorStore index_batch error: {e}")

    def search(self, query: str, top_k: int = 5, filters: Dict[str, Any] = None) -> List[Dict[str, Any]]:
        if not self.is_available():
            return []
            
        try:
            results = self.collection.query(
                query_texts=[query],
                n_results=top_k,
                where=filters
            )
            
            matches = []
            if results["ids"] and len(results["ids"]) > 0:
                for i in range(len(results["ids"][0])):
                    matches.append({
                        "id": results["ids"][0][i],
                        "text": results["documents"][0][i],
                        "metadata": results["metadatas"][0][i],
                        "distance": results["distances"][0][i]
                    })
            return matches
        except Exception as e:
            logger.error(f"VectorStore search error: {e}")
            return []

    def delete(self, doc_id: str):
        if not self.is_available():
            return
            
        try:
            self.collection.delete(ids=[doc_id])
        except Exception as e:
            logger.error(f"VectorStore delete error: {e}")
            
# Singleton instance
vector_store = VectorStore()
