/**
 * config/db.js — MongoDB connection setup.
 *
 * Connects once on startup and logs all connection events.
 * Exports nothing — simply call connectDB() and the mongoose
 * connection is available globally through mongoose.
 */

const mongoose = require("mongoose");

const mongoOptions = {
  maxPoolSize: 20,
  minPoolSize: 5,
  socketTimeoutMS: 45000,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  connectTimeoutMS: 10000,
  heartbeatFrequencyMS: 10000,
  maxIdleTimeMS: 30000,
  family: 4,
};

async function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    const msg = "MONGODB_URI not found in environment variables. Set it in .env (local) or Render dashboard (production).";
    console.error("❌", msg);
    throw new Error(msg);
  }

  // Log which host we're connecting to (mask credentials for safety)
  try {
    const safeUri = uri.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@");
    console.log(`🔌 Connecting to MongoDB: ${safeUri}`);
  } catch (_) {
    console.log("🔌 Connecting to MongoDB...");
  }

  try {
    await mongoose.connect(uri, mongoOptions);
    console.log("✅ MongoDB connected successfully");
    console.log(`   Database: ${mongoose.connection.name}`);
    console.log(`   Host:     ${mongoose.connection.host}`);
    if (mongoose.connection.name === "test") {
      console.warn("⚠ WARNING: Connected to the 'test' database. This is usually unintentional — add a database name to your MONGODB_URI (e.g. .../studentDB?...).");
    }
  } catch (err) {
    console.error("❌ MongoDB connection failed:", err.message);
    throw err;
  }

  mongoose.connection.on("disconnected", () => {
    console.warn("⚠ MongoDB disconnected — will auto-reconnect if possible");
  });

  mongoose.connection.on("reconnected", () => {
    console.log("✅ MongoDB reconnected");
  });

  mongoose.connection.on("error", (err) => {
    console.error("❌ MongoDB runtime error:", err.message);
  });
}

module.exports = connectDB;
