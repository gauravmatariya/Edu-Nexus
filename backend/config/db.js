/**
 * config/db.js — MongoDB connection setup.
 *
 * Connects once on startup and logs all connection events.
 * Exports nothing — simply call connectDB() and the mongoose
 * connection is available globally through mongoose.
 */

const mongoose = require("mongoose");

const mongoOptions = {
  maxPoolSize: 10,
  minPoolSize: 5,
  socketTimeoutMS: 45000,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  connectTimeoutMS: 10000,
  family: 4,
};

async function connectDB() {
  if (!process.env.MONGODB_URI) {
    console.error("❌ MONGODB_URI not found in .env file");
    console.warn("⚠ Proceeding without MongoDB. Only local JSON and Supabase features will fully work.");
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI, mongoOptions);
    console.log("✓ MongoDB Atlas connected successfully");
  } catch (err) {
    console.error("✗ MongoDB connection failed:", err.message);
    console.warn("⚠ Proceeding without MongoDB. Only local JSON and Supabase features will fully work.");
  }

  mongoose.connection.on("disconnected", () => {
    console.warn("⚠ MongoDB disconnected");
  });

  mongoose.connection.on("error", (err) => {
    console.error("MongoDB error:", err.message);
  });
}

module.exports = connectDB;
