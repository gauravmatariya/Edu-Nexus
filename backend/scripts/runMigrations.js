/**
 * scripts/runMigrations.js — Idempotent database migration runner.
 *
 * Migrations are numbered JS files in scripts/migrations/.
 * Each migration is run at most once — completion is recorded in
 * the `_migrations` collection.
 *
 * Usage:
 *   npm run migrate
 *   node scripts/runMigrations.js
 *
 * Safe to re-run — already-completed migrations are skipped.
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const mongoose   = require("mongoose");
const fs         = require("fs");
const path       = require("path");

const MONGO_URI        = process.env.MONGODB_URI;
const MIGRATIONS_DIR   = path.join(__dirname, "migrations");
const COLLECTION_NAME  = "_migrations";

async function run() {
  if (!MONGO_URI) {
    console.error("❌ MONGODB_URI not set");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  console.log("✅ Connected to MongoDB");

  const db          = mongoose.connection.db;
  const migrations  = db.collection(COLLECTION_NAME);

  // Get completed migrations
  const completed = new Set(
    (await migrations.find({}).toArray()).map((m) => m.name)
  );

  // Find all migration files
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.log("No migrations directory found — nothing to run.");
    await mongoose.disconnect();
    return;
  }

  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".js"))
    .sort();

  let ran = 0, skipped = 0;

  for (const file of files) {
    if (completed.has(file)) {
      console.log(`  ⏭  ${file} — already completed`);
      skipped++;
      continue;
    }

    console.log(`  🔄 Running: ${file}`);
    try {
      const migration = require(path.join(MIGRATIONS_DIR, file));
      await migration.up(mongoose.connection);

      // Record as completed
      await migrations.insertOne({
        name:       file,
        completedAt: new Date(),
        nodeVersion: process.version,
      });

      console.log(`  ✅ ${file} — done`);
      ran++;
    } catch (err) {
      console.error(`  ❌ ${file} — FAILED: ${err.message}`);
      await mongoose.disconnect();
      process.exit(1);
    }
  }

  console.log(`\nMigrations complete: ${ran} ran, ${skipped} skipped.`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error("Migration runner error:", err.message);
  process.exit(1);
});
