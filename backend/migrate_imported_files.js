/**
 * migrate_imported_files.js — One-time migration script.
 *
 * Backfills `uploadedByUserId` on any ImportedFile records that were
 * created before the field was made required. Looks up the User by
 * the `uploadedBy` (username) field and writes the ObjectId string.
 *
 * Usage:  node migrate_imported_files.js
 */

require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const ImportedFile = require("./models/ImportedFile");
const { User } = require("./models/User");

(async () => {
  try {
    await connectDB();
    console.log("✓ Connected to database");

    // Find all ImportedFile docs missing uploadedByUserId
    const orphans = await ImportedFile.find({
      $or: [
        { uploadedByUserId: { $exists: false } },
        { uploadedByUserId: null },
        { uploadedByUserId: "" },
      ],
    });

    console.log(`Found ${orphans.length} orphan ImportedFile records to fix`);

    let fixed = 0;
    let skipped = 0;

    for (const doc of orphans) {
      const user = await User.findOne({ username: doc.uploadedBy });
      if (user) {
        doc.uploadedByUserId = user._id.toString();
        await doc.save();
        console.log(`  ✓ Fixed: "${doc.fileName}" → userId=${user._id} (${doc.uploadedBy})`);
        fixed++;
      } else {
        console.warn(`  ⚠ Skipped: "${doc.fileName}" — no user found for username="${doc.uploadedBy}"`);
        skipped++;
      }
    }

    console.log(`\n✓ Migration complete: ${fixed} fixed, ${skipped} skipped`);
    process.exit(0);
  } catch (err) {
    console.error("✗ Migration failed:", err.message);
    process.exit(1);
  }
})();
