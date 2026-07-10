/**
 * ai/infrastructure/StorageAdapter.js
 *
 * Storage Adapter Interface.
 *
 * Defines the contract that any future AI storage backend must implement.
 * Decouples AI services from the specific storage mechanism (MongoDB,
 * PostgreSQL, file system, cloud storage, etc.).
 *
 * CURRENT STATUS: Placeholder interface. All methods throw NotImplementedError.
 *
 * Scope: General-purpose document/record storage for AI artifacts
 * (e.g., conversation summaries, processed document chunks, user preferences).
 * This is distinct from ConversationStorage, which is chat-message-specific.
 */

"use strict";

class NotImplementedError extends Error {
  constructor(method) {
    super(`StorageAdapter: "${method}" is not yet implemented. Wire a concrete adapter in a future phase.`);
    this.name = "NotImplementedError";
  }
}

/**
 * @typedef {Object} StorageDocument
 * @property {string} id          Unique document identifier
 * @property {string} collection  Logical collection / namespace
 * @property {Object} data        Payload
 * @property {Date}   createdAt
 * @property {Date}   updatedAt
 */

class StorageAdapter {
  /**
   * @param {string} collectionName  Logical collection this adapter operates on.
   */
  constructor(collectionName) {
    if (!collectionName) throw new TypeError("StorageAdapter: collectionName is required");
    this.collectionName = collectionName;
  }

  // ── Interface contract ────────────────────────────────────────────────────

  /**
   * Create a new document.
   * @param {Object} data
   * @returns {Promise<StorageDocument>}
   */
  async create(data) {    // eslint-disable-line no-unused-vars
    throw new NotImplementedError("create");
  }

  /**
   * Retrieve a document by id.
   * @param {string} id
   * @returns {Promise<StorageDocument|null>}
   */
  async findById(id) {    // eslint-disable-line no-unused-vars
    throw new NotImplementedError("findById");
  }

  /**
   * Query documents by a filter object.
   * @param {Object} filter
   * @param {{ limit?: number, skip?: number, sort?: Object }} [options]
   * @returns {Promise<StorageDocument[]>}
   */
  async find(filter, options = {}) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("find");
  }

  /**
   * Update a document by id.
   * @param {string} id
   * @param {Object} update  Partial update payload.
   * @returns {Promise<StorageDocument|null>}
   */
  async updateById(id, update) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("updateById");
  }

  /**
   * Delete a document by id.
   * @param {string} id
   * @returns {Promise<boolean>}  true if deleted, false if not found.
   */
  async deleteById(id) {  // eslint-disable-line no-unused-vars
    throw new NotImplementedError("deleteById");
  }

  /**
   * Count documents matching a filter.
   * @param {Object} [filter]
   * @returns {Promise<number>}
   */
  async count(filter = {}) { // eslint-disable-line no-unused-vars
    throw new NotImplementedError("count");
  }

  /**
   * Return adapter metadata for diagnostics.
   * @returns {Object}
   */
  meta() {
    return {
      collection:     this.collectionName,
      implementation: "StorageAdapter (placeholder — not yet wired)",
    };
  }
}

module.exports = { StorageAdapter };
