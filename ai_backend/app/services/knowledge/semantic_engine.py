"""
SemanticMatchingEngine — TF-IDF + Cosine Similarity Deduplication
===================================================================
A Python-first, ML-based semantic deduplication engine.
Used as a second-pass check after rapidfuzz string matching fails
to detect conceptually identical knowledge entries.

No LLM dependency. Uses scikit-learn only.
"""

import logging
from typing import List, Dict, Any, Tuple, Optional

logger = logging.getLogger("ai_backend.knowledge.semantic")

from app.services.intelligence.vector_store import vector_store

# Lazy-loaded to avoid startup overhead
_tfidf = None
_fitted_corpus: List[str] = []
_fitted_records: List[Dict[str, Any]] = []


def _get_vectorizer():
    global _tfidf
    if _tfidf is None:
        from sklearn.feature_extraction.text import TfidfVectorizer

        _tfidf = TfidfVectorizer(
            ngram_range=(1, 2),
            analyzer="char_wb",
            min_df=1,
            sublinear_tf=True,
        )
    return _tfidf


class SemanticMatchingEngine:
    """
    Detects semantically similar knowledge entries using TF-IDF vectorisation
    and cosine similarity. Handles spelling variations, abbreviations, and
    paraphrases that string similarity alone cannot catch.
    """

    SIMILARITY_THRESHOLD = (
        0.82  # Tuned empirically; lower = more aggressive deduplication
    )

    @classmethod
    def fit(cls, records: List[Dict[str, Any]]):
        """
        Fit the TF-IDF model against the current corpus of knowledge record field names.
        Call this after loading records from MongoDB, before running similarity checks.
        """
        global _fitted_corpus, _fitted_records
        if not records:
            return

        _fitted_records = records
        _fitted_corpus = [
            f"{r.get('fieldName', '')} {r.get('standardKey', '')} {r.get('value', '')}"
            for r in records
        ]
        try:
            vectorizer = _get_vectorizer()
            vectorizer.fit(_fitted_corpus)
            logger.info(
                f"SemanticMatchingEngine: fitted on {len(_fitted_corpus)} records."
            )
        except Exception as e:
            logger.warning(f"SemanticMatchingEngine fit failed: {e}")

    @classmethod
    def find_semantic_duplicates(
        cls, candidate_key: str, candidate_value: str, threshold: Optional[float] = None
    ) -> List[Dict[str, Any]]:
        """
        Returns records that are semantically similar to (candidate_key, candidate_value).
        """
        global _fitted_corpus, _fitted_records
        if not _fitted_corpus or not _fitted_records:
            return []

        threshold = threshold or cls.SIMILARITY_THRESHOLD
        query_text = f"{candidate_key} {candidate_value}"

        try:
            from sklearn.metrics.pairwise import cosine_similarity
            import numpy as np

            vectorizer = _get_vectorizer()
            corpus_matrix = vectorizer.transform(_fitted_corpus)
            query_vector = vectorizer.transform([query_text])
            scores = cosine_similarity(query_vector, corpus_matrix)[0]

            matches = []
            for idx, score in enumerate(scores):
                if score >= threshold:
                    record = _fitted_records[idx].copy()
                    record["_semantic_score"] = float(score)
                    matches.append(record)

            # Sort by score descending
            matches.sort(key=lambda x: x["_semantic_score"], reverse=True)
            logger.debug(
                f"Semantic search for '{candidate_key}': {len(matches)} matches above {threshold:.2f}"
            )
            return matches

        except Exception as e:
            logger.warning(f"SemanticMatchingEngine similarity search failed: {e}")
            return []

    @classmethod
    def compute_confidence(cls, score: float) -> float:
        """Maps cosine similarity score to a Knowledge Brain confidence percentage."""
        # Linear mapping: score 0.82 → 70%, score 1.0 → 99%
        return round(
            min(
                99.0,
                70.0
                + (score - cls.SIMILARITY_THRESHOLD)
                / (1.0 - cls.SIMILARITY_THRESHOLD)
                * 29.0,
            ),
            1,
        )

    # ── Phase 5: VectorStore Integration ────────────────────────────────────

    @classmethod
    def embed_and_index(cls, records: List[Dict[str, Any]]):
        """Batch indexes records into the VectorStore."""
        if not vector_store.is_available() or not records:
            return
            
        doc_ids = []
        texts = []
        metadatas = []
        
        for r in records:
            doc_ids.append(str(r.get("_id", r.get("id", ""))))
            texts.append(f"{r.get('fieldName', '')} {r.get('standardKey', '')} {r.get('value', '')}")
            metadatas.append({
                "userId": r.get("userId", ""),
                "instituteId": r.get("instituteId", ""),
                "standardKey": r.get("standardKey", "")
            })
            
        vector_store.index_batch(doc_ids, texts, metadatas)
        logger.info(f"Indexed {len(records)} records in VectorStore.")

    @classmethod
    def semantic_search(cls, query: str, institute_id: str, top_k: int = 5) -> List[Dict[str, Any]]:
        """Searches the VectorStore for semantic matches."""
        if not vector_store.is_available():
            # Fallback to TF-IDF if VectorStore is not available
            return cls.find_semantic_duplicates(query, "", threshold=0.5)[:top_k]
            
        filters = {"instituteId": institute_id}
        return vector_store.search(query, top_k=top_k, filters=filters)

