require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("❌ MONGODB_URI not set.");
    process.exit(1);
  }

  await mongoose.connect(uri, { family: 4 });
  console.log("Connected to MongoDB.");

  const db = mongoose.connection.db;
  const users = await db.collection('users').find({}).toArray();
  let updated = 0;
  for (const u of users) {
    if (u.username !== u.username.toLowerCase()) {
      await db.collection('users').updateOne({ _id: u._id }, { $set: { username: u.username.toLowerCase() } });
      updated++;
      console.log('Normalized username:', u.username, '->', u.username.toLowerCase());
    }
  }
  console.log('Updated', updated, 'usernames to lowercase.');

  // Now update the specific user's password using the raw db collection to avoid any schema issues
  const newPassword = "12081575";
  const hashedPassword = await bcrypt.hash(newPassword, 12);

  const res = await db.collection('users').updateOne(
    { username: "ganapat univercity" },
    { $set: { password: hashedPassword } }
  );

  if (res.modifiedCount > 0) {
    console.log("✅ Updated password for ganapat univercity");
  } else {
    console.log("❌ Could not update password for ganapat univercity (maybe already updated or not found)");
  }

  await mongoose.disconnect();
  console.log("Done.");
}

main().catch(console.error);
