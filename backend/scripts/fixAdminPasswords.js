/**
 * scripts/fixAdminPasswords.js
 *
 * ONE-TIME migration script.
 *
 * Problem discovered:
 *   University Admin and Institute Admin accounts were inserted directly into
 *   MongoDB (via Compass / Atlas UI) either with:
 *     (a) PLAIN-TEXT passwords — bcrypt.compare() fails → HTTP 401
 *     (b) NO password at all   — field is null/undefined → HTTP 401
 *   The login route exclusively uses bcrypt.compare(), so both cases break login.
 *
 * What this script does:
 *   1. Connects to MongoDB using the MONGODB_URI from .env
 *   2. Finds every user whose password is NOT a valid bcrypt hash
 *   3a. If a plain-text password exists → hashes it with bcrypt (cost=12)
 *   3b. If password is null/undefined   → sets TEMP_PASSWORD (configure below)
 *   4. Writes only the password field back — NO other field is touched
 *   5. Prints a summary and exits
 *
 * Safety guarantees:
 *   - Super Admin / newly registered users: already hashed → skipped (no change)
 *   - Idempotent: safe to run multiple times
 *   - Original plain-text passwords are NEVER logged (security)
 *
 * Usage (run once from the backend directory):
 *   node scripts/fixAdminPasswords.js
 */

require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");

// ─────────────────────────────────────────────────────────────────────────────
// ⚠️  CONFIGURE THIS before running:
//   Users with NO password in the DB will be assigned this temporary password.
//   Tell each affected admin to change their password after first login.
// ─────────────────────────────────────────────────────────────────────────────
const TEMP_PASSWORD = "Admin@1234";

// ── Inline schema (avoids circular imports; strict:false accepts any shape) ───
const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    password: { type: String },   // intentionally not required so we can read null rows
    role:     { type: String },
  },
  { strict: false }
);

const User = mongoose.model("User", userSchema);

// ── Bcrypt hash detector ──────────────────────────────────────────────────────
function isBcryptHash(str) {
  // bcryptjs / bcrypt always produce: $2b$NN$... or $2a$NN$... (60 chars total)
  return typeof str === "string" && /^\$2[ab]\$\d{2}\$/.test(str);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("❌  MONGODB_URI not set — check your .env file.");
    process.exit(1);
  }

  console.log("🔌  Connecting to MongoDB…");
  await mongoose.connect(uri, { family: 4 });
  console.log(`✅  Connected to: ${mongoose.connection.name} @ ${mongoose.connection.host}\n`);

  // Fetch ALL users
  const allUsers = await User.find({}, { username: 1, password: 1, role: 1 }).lean();
  console.log(`📋  Total users in collection: ${allUsers.length}`);

  // Split: already-hashed (skip) vs needs migration
  const needsMigration = allUsers.filter(u => !isBcryptHash(u.password));

  if (needsMigration.length === 0) {
    console.log("✅  All passwords are already bcrypt-hashed. Nothing to do.");
    await mongoose.disconnect();
    return;
  }

  console.log(`\n⚠️   Found ${needsMigration.length} user(s) that need migration:\n`);

  let hashedPlainText = 0;
  let assignedTemp    = 0;
  let failed          = 0;
  const tempPwUsers   = [];

  for (const u of needsMigration) {
    try {
      let plainText;

      if (u.password && typeof u.password === "string" && u.password.trim() !== "") {
        // Case A: Plain-text password exists — hash it
        plainText = u.password;
        console.log(`  🔒  [${u.role}] ${u.username}  →  plain-text password detected, hashing…`);
        hashedPlainText++;
      } else {
        // Case B: No password at all — assign temporary password
        plainText = TEMP_PASSWORD;
        tempPwUsers.push({ username: u.username, role: u.role });
        console.log(`  🆕  [${u.role}] ${u.username}  →  NO password in DB, assigning temporary password…`);
        assignedTemp++;
      }

      const hashed = await bcrypt.hash(plainText, 12);

      await User.updateOne(
        { _id: u._id },
        { $set: { password: hashed } }
      );

      console.log(`       ✅  Done.\n`);
    } catch (err) {
      console.error(`  ❌  [${u.role}] ${u.username}  →  FAILED: ${err.message}\n`);
      failed++;
    }
  }

  console.log("─".repeat(52));
  console.log("Migration complete:");
  console.log(`  Hashed plain-text passwords : ${hashedPlainText}`);
  console.log(`  Assigned temp password      : ${assignedTemp}`);
  console.log(`  Failed                      : ${failed}`);
  console.log(`  Skipped (already hashed)    : ${allUsers.length - needsMigration.length}`);
  console.log("─".repeat(52) + "\n");

  if (tempPwUsers.length > 0) {
    console.log("⚠️  The following users had NO password and were given a temporary password:");
    console.log(`\n   Temporary password: "${TEMP_PASSWORD}"\n`);
    for (const u of tempPwUsers) {
      console.log(`   • [${u.role}] username: ${u.username}`);
    }
    console.log("\n   ➡  These users MUST change their password after first login.");
    console.log("   ➡  Inform each admin of their temporary password.\n");
  }

  if (failed === 0) {
    console.log("🎉  Migration successful. All users can now log in.");
  } else {
    console.warn("⚠️  Some migrations failed. Check the errors above.");
  }

  await mongoose.disconnect();
  console.log("\n🔌  Disconnected. Done.");
}

main().catch(err => {
  console.error("❌  Fatal error:", err.message);
  process.exit(1);
});
