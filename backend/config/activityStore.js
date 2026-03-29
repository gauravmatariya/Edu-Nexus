/**
 * config/activityStore.js — JSON flat-file persistence for activity records.
 *
 * This is the current data layer for activities (will be replaced by Supabase).
 * All reads and writes go through the functions here so we have one place to
 * swap the storage backend.
 */

const fs   = require("fs");
const path = require("path");

const STORE_PATH = path.join(__dirname, "..", "activityStore.json");

/**
 * Load the activity store from disk.
 * Handles the old flat format { section: rows[] } by migrating it to
 * the file-grouped format { "Default": { section: rows[] } }.
 * @returns {object}
 */
function loadActivityStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf-8"));
      // Migrate old flat format
      const keys = Object.keys(raw);
      if (keys.length > 0 && Array.isArray(raw[keys[0]])) {
        console.log("⚠ Migrating old flat store format to file-grouped format");
        return { Default: raw };
      }
      return raw;
    }
  } catch (err) {
    console.warn("⚠ Failed to load activity store, starting fresh:", err.message);
  }
  return {};
}

/**
 * Persist the activity store to disk.
 * @param {object} store
 */
function saveActivityStore(store) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.error("✗ Failed to save activity store:", err.message);
  }
}

// Singleton — loaded once at startup, mutated in-place by routes.
const activityStore = loadActivityStore();

const fileCount  = Object.keys(activityStore).length;
const totalRecs  = Object.values(activityStore).reduce(
  (sum, f) => sum + Object.values(f).reduce((s2, arr) => s2 + arr.length, 0),
  0
);
console.log(`✓ Activity store loaded (${fileCount} files, ${totalRecs} total records)`);

module.exports = { activityStore, saveActivityStore };
