/**
 * models/User.js — Enterprise user identity model.
 *
 * Roles: student | faculty | admin | institute_admin | university_admin | super_admin
 *
 * Phase 10 additions:
 *  - sessions[]           — concurrent session tracking (max 5)
 *  - failedLoginAttempts  — bruteforce lockout counter
 *  - lockedUntil          — account lockout timestamp
 *  - passwordChangedAt    — invalidate tokens issued before password change
 *  - passwordHistory[]    — prevent last-5-password reuse
 *  - permissions[]        — per-user permission overrides (delegation)
 *  - mfaEnabled, mfaSecret — TOTP MFA support (opt-in)
 */

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const crypto   = require("crypto");

// ── Session sub-schema ────────────────────────────────────────────────────
const sessionSchema = new mongoose.Schema(
  {
    sessionId:  { type: String, required: true },
    ip:         { type: String, default: "" },
    deviceInfo: { type: String, default: "" },  // User-Agent truncated
    createdAt:  { type: Date, default: Date.now },
    lastUsed:   { type: Date, default: Date.now },
    expiresAt:  { type: Date, required: true },
  },
  { _id: false }
);

// ── Main schema ───────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema(
  {
    // ── Identity ─────────────────────────────────────────────────────────
    name: { type: String, trim: true, default: "" },
    username: {
      type: String, required: true, unique: true, trim: true, lowercase: true
    },

    // ── Contact ──────────────────────────────────────────────────────────
    email: { type: String, unique: true, sparse: true, trim: true, lowercase: true },
    mobile: { type: String, trim: true },
    dob:    { type: Date },
    enrollment_no: { type: String, unique: true, sparse: true, trim: true },

    // ── Auth ──────────────────────────────────────────────────────────────
    password: { type: String, required: true },

    // ── Password History (prevent reuse of last 5) ────────────────────────
    passwordHistory: { type: [String], default: [] },

    // ── Password Change Tracking (for token invalidation) ────────────────
    passwordChangedAt: { type: Date, default: null },

    // ── Account Lockout ───────────────────────────────────────────────────
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil:         { type: Date, default: null },

    // ── MFA (opt-in TOTP) ─────────────────────────────────────────────────
    mfaEnabled:     { type: Boolean, default: false },
    mfaSecret:      { type: String, default: null },  // Encrypted TOTP secret
    mfaBackupCodes: { type: [String], default: [] }, // Hashed backup codes

    // ── Role ──────────────────────────────────────────────────────────────
    role: {
      type:    String,
      enum:    ["student", "faculty", "super_admin", "admin", "university_admin", "institute_admin"],
      default: "student",
    },

    // ── Per-user permission overrides (delegation) ────────────────────────
    permissions: { type: [String], default: [] },

    // ── Organization ─────────────────────────────────────────────────────
    instituteName: { type: String, trim: true, default: "" },
    department:    { type: String, trim: true, default: "" },

    // ── Concurrent Sessions (max 5) ───────────────────────────────────────
    sessions: { type: [sessionSchema], default: [] },

    // ── Internal ─────────────────────────────────────────────────────────
    userId: { type: String, default: () => crypto.randomUUID() },
    modules: { type: Map, of: mongoose.Schema.Types.Mixed, default: {} },
    created_at: { type: Date, default: Date.now },

    // ── Google Drive (per-user OAuth tokens) ─────────────────────────────
    google: {
      access_token:  { type: String, default: null },
      refresh_token: { type: String, default: null },
      expiry_date:   { type: Number, default: null },
      email:         { type: String, default: null },
    },
  },
  { minimize: false }
);

// ── Indexes ───────────────────────────────────────────────────────────────
userSchema.index({ userId: 1 });
userSchema.index({ role: 1, instituteName: 1 });
userSchema.index({ role: 1, instituteName: 1, department: 1 });
userSchema.index({ "sessions.sessionId": 1 });
userSchema.index({ lockedUntil: 1 }, { sparse: true });

// ── Instance methods ──────────────────────────────────────────────────────

/**
 * Check if account is currently locked.
 */
userSchema.methods.isLocked = function () {
  return this.lockedUntil && this.lockedUntil > new Date();
};

/**
 * Record a failed login attempt. Lock account after threshold.
 */
userSchema.methods.recordFailedLogin = async function (maxAttempts = 5, lockMins = 15) {
  this.failedLoginAttempts += 1;
  if (this.failedLoginAttempts >= maxAttempts) {
    this.lockedUntil = new Date(Date.now() + lockMins * 60 * 1000);
  }
  await this.save();
};

/**
 * Reset failed login counter after successful login.
 */
userSchema.methods.resetLoginAttempts = async function () {
  if (this.failedLoginAttempts > 0 || this.lockedUntil) {
    this.failedLoginAttempts = 0;
    this.lockedUntil = null;
    await this.save();
  }
};

/**
 * Check if a password was recently used (last 5).
 */
userSchema.methods.isPasswordReused = async function (plainPassword) {
  for (const hash of (this.passwordHistory || [])) {
    if (await bcrypt.compare(plainPassword, hash)) return true;
  }
  return false;
};

/**
 * Add a session. Evicts oldest session if > maxSessions.
 */
userSchema.methods.addSession = function (sessionData, maxSessions = 5) {
  // Remove expired sessions first
  const now = new Date();
  this.sessions = this.sessions.filter((s) => s.expiresAt > now);

  // Evict oldest if at capacity
  if (this.sessions.length >= maxSessions) {
    this.sessions.sort((a, b) => a.lastUsed - b.lastUsed);
    this.sessions.shift();
  }

  this.sessions.push(sessionData);
};

/**
 * Remove a specific session.
 */
userSchema.methods.removeSession = function (sessionId) {
  this.sessions = this.sessions.filter((s) => s.sessionId !== sessionId);
};

/**
 * Check if a token was issued before the last password change.
 * @param {number} iat — JWT iat claim (seconds since epoch)
 */
userSchema.methods.tokenIssuedBeforePasswordChange = function (iat) {
  if (!this.passwordChangedAt) return false;
  return Math.floor(this.passwordChangedAt.getTime() / 1000) > iat;
};

// ── Model ─────────────────────────────────────────────────────────────────
const User = mongoose.model("User", userSchema);

// ── Seed default super admin ──────────────────────────────────────────────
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
      created_at: new Date(),
    });

    console.log("🌱 Default Super Admin created  →  username: 9328780791  |  password: 12081575");
  } catch (err) {
    if (err.code !== 11000) {
      console.error("❌ seedDefaultUsers error:", err.message);
    }
  }
}

module.exports = { User, seedDefaultUsers };
