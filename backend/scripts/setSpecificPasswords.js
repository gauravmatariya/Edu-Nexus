require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    password: { type: String },
    role: { type: String },
  },
  { strict: false }
);

const User = mongoose.model("User", userSchema);

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("❌ MONGODB_URI not set.");
    process.exit(1);
  }

  await mongoose.connect(uri, { family: 4 });
  console.log("Connected to MongoDB.");

  const targetUsers = [
    "23012021084",
    "ganapat univercity", // Note: The schema enforces lowercase for usernames
    "uvpce"
  ];

  const newPassword = "12081575";
  const hashedPassword = await bcrypt.hash(newPassword, 12);

  for (const username of targetUsers) {
    const user = await User.findOne({ username: username.toLowerCase() });
    
    if (user) {
      await User.updateOne({ _id: user._id }, { $set: { password: hashedPassword } });
      console.log(`✅ Updated password for ${username}`);
    } else {
      console.log(`❌ User not found: ${username}`);
    }
  }

  await mongoose.disconnect();
  console.log("Done.");
}

main().catch(console.error);
