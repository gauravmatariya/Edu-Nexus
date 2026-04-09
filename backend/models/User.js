/**
 * models/User.js — Mongoose schema for authentication / user management.
 *
 * Roles:
 *  super_admin  — full access, can manage all users
 *  admin        — can manage faculty and students
 *  faculty      — submits activity records, sees own data only
 *  student      — submits own activity records
 *
 * NOTE: When switching to Supabase, this model + the seedDefaultUsers()
 * function will be replaced by the `profiles` table + RLS policies.
 */

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    // Core auth fields
    username:     { type: String, required: true, unique: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["super_admin", "admin", "faculty", "student"],
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // Profile fields
    fullName:         { type: String, default: "", trim: true },
    displayName:      { type: String, default: "" },
    email:            { type: String, default: "", trim: true, lowercase: true },
    mobile:           { type: String, default: "" },
    dateOfBirth:      { type: String, default: "" },     // stored as YYYY-MM-DD
    enrollmentNumber: { type: String, default: "" },     // unique for students
    institute:        { type: String, default: "", trim: true },
    instituteId:      { type: String, default: "", trim: true },   // For scoping queries
    universityId:     { type: String, default: "", trim: true },   // For scoping queries
    department:       { type: String, default: "", trim: true },
    designation:      { type: String, default: "", trim: true },   // faculty only
    employeeCode:     { type: String, default: "", trim: true },   // faculty only
    profilePicture:   { type: String, default: "" },               // URL or path

    // Meta
    isSeeded: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Sparse unique indexes (allow multiple empty strings for seeded/demo accounts)
userSchema.index(
  { email: 1 },
  { unique: true, sparse: true, partialFilterExpression: { email: { $gt: "" } } }
);
userSchema.index(
  { enrollmentNumber: 1 },
  { unique: true, sparse: true, partialFilterExpression: { enrollmentNumber: { $gt: "" } } }
);

// Performance Indexes for Scalability
userSchema.index({ role: 1 });
userSchema.index({ instituteId: 1 });
userSchema.index({ universityId: 1 });

const User = mongoose.model("User", userSchema);

// ---------------------------------------------------------------------------
// Seed default accounts on first startup
// ---------------------------------------------------------------------------

/**
 * Ensures at least one super_admin and one each of admin, faculty, student
 * exist in the database. Safe to call repeatedly — skips if already seeded.
 */
async function seedDefaultUsers() {
  try {
    // 1. Ensure Super Admin
    const hasSuperAdmin = await User.exists({ role: "super_admin" });
    if (!hasSuperAdmin) {
      const passwordHash = await bcrypt.hash("12081575", 10);
      await User.create({
        username:    "9328780791",
        passwordHash,
        role:        "super_admin",
        displayName: "Super Admin",
        fullName:    "System Super Administrator",
        isSeeded:    true,
      });
      console.log("✓ Super Admin seeded (9328780791 / 12081575)");
    }

    // 2. Seed basic roles if none exist yet
    const count = await User.countDocuments({ role: { $ne: "super_admin" } });
    if (count === 0) {
      const defaults = [
        { username: "admin",   password: "Admin@1234",   role: "admin",   displayName: "Administrator",  fullName: "System Administrator" },
        { username: "faculty", password: "Faculty@1234", role: "faculty", displayName: "Faculty Member",  fullName: "Demo Faculty"         },
        { username: "student", password: "Student@1234", role: "student", displayName: "Student User",    fullName: "Demo Student"         },
      ];
      for (const u of defaults) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        await User.create({
          username: u.username, passwordHash, role: u.role,
          displayName: u.displayName, fullName: u.fullName, isSeeded: true,
        });
      }
      console.log("✓ Default roles seeded (admin, faculty, student)");
    } else {
      console.log(`✓ Regular user accounts found (${count} users)`);
    }
  } catch (err) {
    console.error("✗ User seeding failed:", err.message);
  }
}

module.exports = { User, seedDefaultUsers };
