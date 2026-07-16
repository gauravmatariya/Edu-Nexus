/**
 * models/User.js
 *
 * Single "users" collection.
 * Roles: student | faculty | super_admin
 *
 * The super_admin user is seeded automatically on server start.
 * email and enrollment_no are optional so that the seeded admin
 * doesn't require them.
 */

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const crypto   = require("crypto");

const userSchema = new mongoose.Schema(
  {
    // ── Identity ─────────────────────────────────────────────────────
    name: {
      type:    String,
      trim:    true,
      default: ""
    },
    username: {
      type:      String,
      required:  true,
      unique:    true,
      trim:      true,
      lowercase: true
    },

    // ── Contact (optional for seeded admin) ──────────────────────────
    email: {
      type:      String,
      unique:    true,
      sparse:    true,   // allows multiple documents with no email
      trim:      true,
      lowercase: true
    },
    mobile: {
      type: String,
      trim: true
    },
    dob: {
      type: Date
    },
    enrollment_no: {
      type:   String,
      unique: true,
      sparse: true,
      trim:   true
    },

    // ── Auth ──────────────────────────────────────────────────────────
    password: {
      type:     String,
      required: true
    },

    // ── Role ──────────────────────────────────────────────────────────
    role: {
      type:    String,
      enum:    ["student", "faculty", "super_admin", "admin", "university_admin", "institute_admin"],
      default: "student"
    },
    instituteName: {
      type: String,
      trim: true,
      default: ""
    },

    // ── Department (mandatory for faculty, ignored for other roles) ───────
    department: {
      type:    String,
      trim:    true,
      default: ""
    },

    // ── Internal ─────────────────────────────────────────────────────
    userId: {
      type:    String,
      default: () => crypto.randomUUID()
    },
    modules: {
      type:    Map,
      of:      mongoose.Schema.Types.Mixed,
      default: {}
    },
    created_at: {
      type:    Date,
      default: Date.now
    },

    // ── Google Drive (per-user OAuth tokens) ─────────────────────────
    google: {
      access_token:  { type: String, default: null },
      refresh_token: { type: String, default: null },
      expiry_date:   { type: Number, default: null },  // ms timestamp
      email:         { type: String, default: null }   // connected Google account
    }
  },
  { minimize: false }
);

const User = mongoose.model("User", userSchema);

// ── Indexes for common query patterns ─────────────────────────────────────
// username and email already have `unique: true` in the schema (auto-indexed).
// These additional indexes accelerate the most frequent lookup patterns.
userSchema.index({ userId: 1 });
userSchema.index({ role: 1, instituteName: 1 });
userSchema.index({ role: 1, instituteName: 1, department: 1 });

/**
 * seedDefaultUsers — called on every server start.
 *
 * Creates the default super_admin (username: admin, password: 123456)
 * if it does not already exist. Safe to call repeatedly.
 */
async function seedDefaultUsers() {
  try {
    const exists = await User.findOne({ username: "9328780791" });
    if (exists) {
      console.log("✅ Super Admin already exists — skipping seed.");
      return;
    }

    const hashedPassword = await bcrypt.hash("12081575", 12);
    await User.create({
      name:       "Super Admin",
      username:   "9328780791",
      password:   hashedPassword,
      role:       "super_admin",
      created_at: new Date()
    });

    console.log("🌱 Default Super Admin created  →  username: 9328780791  |  password: 12081575");
  } catch (err) {
    // Ignore duplicate-key races (two processes starting simultaneously)
    if (err.code !== 11000) {
      console.error("❌ seedDefaultUsers error:", err.message);
    }
  }
}

module.exports = { User, seedDefaultUsers };
