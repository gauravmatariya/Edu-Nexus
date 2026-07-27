/**
 * Migration 001 — Add sessions array to User documents.
 * Backfills sessions: [] on all User documents that lack it.
 * Non-destructive and idempotent.
 */

exports.up = async function (connection) {
  const result = await connection.collection("users").updateMany(
    { sessions: { $exists: false } },
    { $set: { sessions: [], failedLoginAttempts: 0, lockedUntil: null, permissions: [] } }
  );
  console.log(`    → Updated ${result.modifiedCount} user document(s) with sessions field`);
};

exports.down = async function (connection) {
  await connection.collection("users").updateMany(
    {},
    { $unset: { sessions: "", failedLoginAttempts: "", lockedUntil: "", permissions: "" } }
  );
};
