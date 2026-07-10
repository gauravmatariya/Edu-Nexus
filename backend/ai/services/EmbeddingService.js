/**
 * ai/services/EmbeddingService.js
 *
 * Embedding Service — Interface Contract.
 *
 * Creates and retrieves vector embeddings of NAAC documents for
 * semantic similarity search (RAG — Retrieval Augmented Generation).
 *
 * CURRENT STATUS: Interface contract defined. Implementation pending.
 * Requires: an embedding model, a vector store, and an approved data
 * retention policy before implementation.
 *
 * @phase phase-3
 */

"use strict";

class EmbeddingService {
  /**
   * Create vector embeddings for an array of text inputs.
   *
   * @param {string[]} texts
   * @returns {Promise<number[][]>}  Array of embedding vectors
   */
  async embed(texts) {  // eslint-disable-line no-unused-vars
    throw new Error("EmbeddingService.embed(): Not yet implemented. Pending phase-3 approval.");
  }

  /**
   * Find the most semantically similar documents to a query.
   *
   * @param {string} query
   * @param {number} [topK=5]
   * @returns {Promise<Array<{ id: string, score: number, content: string }>>}
   */
  async similaritySearch(query, topK = 5) {  // eslint-disable-line no-unused-vars
    throw new Error("EmbeddingService.similaritySearch(): Not yet implemented. Pending phase-3 approval.");
  }

  /**
   * Store a document's embedding in the vector store.
   *
   * @param {string} docId
   * @param {string} content
   * @param {Object} [metadata]
   * @returns {Promise<void>}
   */
  async indexDocument(docId, content, metadata = {}) {  // eslint-disable-line no-unused-vars
    throw new Error("EmbeddingService.indexDocument(): Not yet implemented. Pending phase-3 approval.");
  }

  /**
   * Remove a document's embedding from the vector store.
   * @param {string} docId
   * @returns {Promise<void>}
   */
  async removeDocument(docId) {  // eslint-disable-line no-unused-vars
    throw new Error("EmbeddingService.removeDocument(): Not yet implemented. Pending phase-3 approval.");
  }
}

module.exports = { EmbeddingService };
