require("dotenv").config();
const connectDB = require("./config/db");
const { User } = require("./models/User");
const bcrypt = require("bcryptjs");

(async () => {
  await connectDB();
  const passwordHash = await bcrypt.hash("12081575", 10);
  
  await User.updateOne(
    { username: "9328780791" },
    {
      $set: {
        role: "super_admin",
        passwordHash,
        displayName: "Super Admin",
        fullName: "System Super Administrator",
        isSeeded: true
      }
    },
    { upsert: true }
  );
  console.log("Super Admin 9328780791 securely updated/seeded.");
  process.exit(0);
})();
