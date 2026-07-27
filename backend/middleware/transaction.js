/**
 * middleware/transaction.js — Mongoose atomic transaction wrapper.
 *
 * Provides withTransaction(fn) which wraps operations in a MongoDB
 * session transaction with automatic commit/rollback.
 *
 * Use for:
 *  - Record approval (status change + audit log in one atomic write)
 *  - User deletion (user + sessions + related records)
 *  - Backup restore (all-or-nothing restore)
 *
 * Requires:
 *  - MongoDB replica set (transactions require oplog)
 *  - In local dev without replica set, falls back to no-transaction mode.
 *
 * Usage:
 *   const { withTransaction } = require("../middleware/transaction");
 *   const result = await withTransaction(async (session) => {
 *     await Record.updateOne({ _id }, { status: "approved" }, { session });
 *     await AuditLog.create([{ ... }], { session });
 *     return { approved: true };
 *   });
 */

const mongoose = require("mongoose");
const logger   = require("../utils/logger");

/**
 * Execute fn inside a MongoDB transaction.
 *
 * @param {Function} fn    — async (session) => result
 * @param {Object}   [opts]
 * @param {boolean}  [opts.retry=true] — Retry once on transient errors
 * @returns {Promise<*>}   — return value of fn
 */
async function withTransaction(fn, opts = {}) {
  const { retry = true } = opts;

  // Check if transactions are supported (replica set required)
  const supportsTransactions = mongoose.connection.readyState === 1 &&
    mongoose.connection.db?.topology?.description?.type !== "Single";

  if (!supportsTransactions) {
    // Fallback: execute without transaction (development / standalone MongoDB)
    logger.warn("withTransaction: MongoDB is not a replica set — running without transaction");
    return fn(null);
  }

  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    }, {
      readConcern:  { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    return result;
  } catch (err) {
    // Retry once on transient transaction errors
    if (retry && (err.errorLabels?.includes("TransientTransactionError") || err.code === 24)) {
      logger.warn("Transient transaction error — retrying", { code: err.code });
      return withTransaction(fn, { retry: false });
    }
    logger.error("Transaction failed and rolled back", { err: err.message });
    throw err;
  } finally {
    await session.endSession();
  }
}

module.exports = { withTransaction };
