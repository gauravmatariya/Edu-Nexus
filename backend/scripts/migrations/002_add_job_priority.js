/**
 * Migration 002 — Backfill priority on ProcessingJob documents.
 * Sets priority: 2 (normal) on all existing jobs that lack the field.
 * Non-destructive and idempotent.
 */

exports.up = async function (connection) {
  const result = await connection.collection("processingjobs").updateMany(
    { priority: { $exists: false } },
    { $set: { priority: 2, workerNode: "", deadLetterReason: null, cancelledAt: null, cancelledBy: null, dependsOn: [] } }
  );
  console.log(`    → Updated ${result.modifiedCount} job document(s) with priority field`);
};

exports.down = async function (connection) {
  await connection.collection("processingjobs").updateMany(
    {},
    { $unset: { priority: "", workerNode: "", deadLetterReason: "", cancelledAt: "", cancelledBy: "", dependsOn: "" } }
  );
};
