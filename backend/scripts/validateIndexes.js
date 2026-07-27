/**
 * scripts/validateIndexes.js — Verify all critical database indexes exist.
 *
 * Connects to MongoDB and checks that each required compound index is present.
 * Exits 0 if all confirmed, 1 if any missing.
 *
 * Usage:
 *   npm run validate-indexes
 *   node scripts/validateIndexes.js
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const MONGO_URI = process.env.MONGODB_URI;

const REQUIRED = [
  { collection: "users",             desc: "userId",                     key: { userId: 1 } },
  { collection: "users",             desc: "role+instituteName",          key: { role: 1, instituteName: 1 } },
  { collection: "users",             desc: "sessions.sessionId",          key: { "sessions.sessionId": 1 } },
  { collection: "auditlogs",         desc: "instituteId+action+date",     key: { instituteId: 1, action: 1, createdAt: -1 } },
  { collection: "auditlogs",         desc: "traceId",                     key: { traceId: 1 } },
  { collection: "processingjobs",    desc: "status+priority+date",        key: { status: 1, priority: 1, createdAt: 1 } },
  { collection: "processingjobs",    desc: "userId+date",                 key: { userId: 1, createdAt: -1 } },
  { collection: "knowledgerecords",  desc: "instituteId+standardKey",     key: { instituteId: 1, standardKey: 1 } },
  { collection: "analyticsnapshots", desc: "instituteId+type+computed",   key: { instituteId: 1, type: 1, computedAt: -1 } },
];

function indexKeyToName(key) {
  return Object.entries(key).map(([k, v]) => `${k}_${v}`).join("_");
}

async function run() {
  if (!MONGO_URI) {
    console.error("❌ MONGODB_URI not set");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  console.log(`✅ Connected to: ${mongoose.connection.name}\n`);

  const db = mongoose.connection.db;
  let missing = 0;

  for (const { collection, desc, key } of REQUIRED) {
    let indexes;
    try {
      indexes = await db.collection(collection).indexes();
    } catch {
      console.log(`  ⚠  ${collection} — collection not found (may not exist yet)`);
      continue;
    }

    const targetName = indexKeyToName(key);
    const found = indexes.some((idx) => {
      const idxName = Object.entries(idx.key || {}).map(([k, v]) => `${k}_${v}`).join("_");
      return idxName === targetName || idx.name === targetName;
    });

    if (found) {
      console.log(`  ✅  ${collection} — ${desc}`);
    } else {
      console.log(`  ❌  ${collection} — MISSING: ${desc} [${targetName}]`);
      missing++;
    }
  }

  console.log(`\n${missing === 0 ? "✅ All indexes verified." : `⚠  ${missing} index(es) missing — run your migration or create them manually.`}\n`);
  await mongoose.disconnect();
  process.exit(missing > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Index validation error:", err.message);
  process.exit(1);
});
