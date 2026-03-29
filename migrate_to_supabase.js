/**
 * migrate_to_supabase.js — one-time migration script.
 *
 * Reads the existing activityStore.json flat-file and inserts all records
 * into the Supabase activity_files + activity_records tables.
 *
 * Usage (run from the project root):
 *   node migrate_to_supabase.js
 *
 * Prerequisites:
 *   1. npm install @supabase/supabase-js dotenv  (in the project root or backend)
 *   2. Create a .env file in the same directory with:
 *        SUPABASE_URL=https://xxxx.supabase.co
 *        SUPABASE_SERVICE_KEY=<your service role key>   ← NOT the anon key
 *        MIGRATION_USER_ID=<UUID of the super_admin in auth.users>
 *
 * The script is idempotent — re-running it will skip files that already exist.
 */

require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

// ─── Config ──────────────────────────────────────────────────────────────────

const STORE_PATH = path.join(__dirname, "backend", "activityStore.json");

const supabaseUrl       = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_KEY; // service role key
const migrationUserId   = process.env.MIGRATION_USER_ID;    // super admin UUID

if (!supabaseUrl || !supabaseServiceKey || !migrationUserId) {
  console.error(
    "❌  Missing env vars. Make sure SUPABASE_URL, SUPABASE_SERVICE_KEY, " +
    "and MIGRATION_USER_ID are set in your .env file."
  );
  process.exit(1);
}

// Use service role client to bypass RLS during migration
const supabase = createClient(supabaseUrl, supabaseServiceKey);

// ─── Load store ───────────────────────────────────────────────────────────────

let store;
try {
  store = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
} catch (err) {
  console.error("❌  Could not read activityStore.json:", err.message);
  process.exit(1);
}

// Handle the old flat format { sectionName: rows[] }
const isOldFormat =
  Object.keys(store).length > 0 && Array.isArray(Object.values(store)[0]);
if (isOldFormat) {
  store = { Default: store };
}

// ─── Migration ────────────────────────────────────────────────────────────────

async function migrate() {
  const fileNames = Object.keys(store);
  console.log(`\n📦  Found ${fileNames.length} file(s) in activityStore.json`);

  let totalInserted = 0;
  let totalSkipped  = 0;

  for (const fileName of fileNames) {
    const fileData = store[fileName]; // { sectionName: [[col,...], ...] }

    // Upsert the activity_files row
    const { data: existingFile } = await supabase
      .from("activity_files")
      .select("id")
      .eq("file_name", fileName)
      .eq("created_by", migrationUserId)
      .maybeSingle();

    let fileId;
    if (existingFile) {
      fileId = existingFile.id;
      console.log(`  ⏩  Skipping file (already exists): ${fileName}`);
      totalSkipped++;
    } else {
      const { data: newFile, error } = await supabase
        .from("activity_files")
        .insert({ file_name: fileName, created_by: migrationUserId })
        .select("id")
        .single();

      if (error) {
        console.error(`  ❌  Failed to create file "${fileName}":`, error.message);
        continue;
      }
      fileId = newFile.id;
      console.log(`  ✅  Created file: ${fileName} (id: ${fileId})`);
    }

    // Insert all records for this file
    const recordsToInsert = [];
    for (const [sectionName, rows] of Object.entries(fileData)) {
      if (!Array.isArray(rows)) continue;
      for (const rowData of rows) {
        recordsToInsert.push({
          file_id:      fileId,
          section_name: sectionName,
          row_data:     rowData,
          submitted_by: migrationUserId,
        });
      }
    }

    if (recordsToInsert.length > 0) {
      const { error: insertErr } = await supabase
        .from("activity_records")
        .insert(recordsToInsert);

      if (insertErr) {
        console.error(
          `  ❌  Failed to insert records for "${fileName}":`,
          insertErr.message
        );
      } else {
        console.log(
          `     └─ Inserted ${recordsToInsert.length} records across ${
            Object.keys(fileData).length
          } sections`
        );
        totalInserted += recordsToInsert.length;
      }
    }
  }

  console.log(`\n🎉  Migration complete!`);
  console.log(`    Records inserted : ${totalInserted}`);
  console.log(`    Files skipped    : ${totalSkipped}`);
}

migrate().catch((err) => {
  console.error("❌  Migration failed:", err.message);
  process.exit(1);
});
