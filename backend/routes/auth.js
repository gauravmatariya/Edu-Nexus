const express = require("express");
const router  = express.Router();
const bcrypt  = require("bcryptjs");
const jwt     = require("jsonwebtoken");
const { User } = require("../models/User");
const { JWT_SECRET } = require("../middleware/auth");

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

/* ═══════════════════════════════════════════════════════════════════
 * POST /signup
 *
 * Accepts:
 *   name, username, email, mobile, dob, enrollment_no, password, role
 *
 * - Hashes password with bcrypt before storage
 * - Enforces uniqueness: username, email, enrollment_no (students)
 * - Does NOT return user data beyond the new userId
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/signup", async (req, res) => {
  try {
    const {
      name,
      username,
      email,
      mobile,
      dob,
      enrollment_no,
      password,
      role,
      instituteName
    } = req.body;

    // ── Required field validation ──────────────────────────────────
    if (!name || !username || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing: name, username, email, password, role."
      });
    }

    // ── Role whitelist ─────────────────────────────────────────────
    const allowedRoles = ["student", "faculty"];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be 'student' or 'faculty'."
      });
    }

    // ── Uniqueness checks ──────────────────────────────────────────
    const [emailExists, usernameExists] = await Promise.all([
      User.findOne({ email:    email.toLowerCase()    }),
      User.findOne({ username: username.toLowerCase() }),
    ]);

    if (emailExists) {
      return res.status(409).json({ success: false, message: "Email is already registered." });
    }
    if (usernameExists) {
      return res.status(409).json({ success: false, message: "Username is already taken." });
    }

    // enrollment_no must be unique for students (optional for faculty)
    if (enrollment_no && enrollment_no.trim()) {
      const enrollExists = await User.findOne({ enrollment_no: enrollment_no.trim() });
      if (enrollExists) {
        return res.status(409).json({ success: false, message: "Enrollment number already exists." });
      }
    }

    // ── Hash password ──────────────────────────────────────────────
    const hashedPassword = await bcrypt.hash(password, 12);

    // ── Create user ────────────────────────────────────────────────
    const newUser = await User.create({
      name:          name.trim(),
      username:      username.trim().toLowerCase(),
      email:         email.trim().toLowerCase(),
      mobile:        mobile    ? mobile.trim()           : undefined,
      dob:           dob       ? new Date(dob)           : undefined,
      enrollment_no: enrollment_no ? enrollment_no.trim() : undefined,
      password:      hashedPassword,
      role,
      instituteName: instituteName ? instituteName.trim() : "",
      created_at:    new Date()
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      userId:  newUser.userId
    });
  } catch (err) {
    console.error("Signup error:", err);
    // Mongoose duplicate key error (E11000)
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || "field";
      return res.status(409).json({
        success: false,
        message: `${field.charAt(0).toUpperCase() + field.slice(1)} already exists.`
      });
    }
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
});

/* ═══════════════════════════════════════════════════════════════════
 * POST /login
 *
 * Accepts: { username, password }   (NOT email)
 *
 * - Look up user by username (case-insensitive)
 * - Verify password with bcrypt
 * - Return JWT + minimal user info (name, email, role)
 * ═══════════════════════════════════════════════════════════════════ */
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required."
      });
    }

    // ── Find by username (stored lowercase) ────────────────────────
    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password."
      });
    }

    // ── Verify password ────────────────────────────────────────────
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password."
      });
    }

    // ── Persist userId to DB if Mongoose only generated it in-memory ──
    // Mongoose schema defaults are applied in-memory when reading a doc that
    // has no value for that field.  Without this save the JWT would contain a
    // UUID that never exists in MongoDB, causing "User not found" on every API call.
    let finalUserId = user.userId;
    if (!user.$__isNew && !(await User.exists({ _id: user._id, userId: { $exists: true, $ne: null } }))) {
      // userId is missing in DB — persist what Mongoose generated in-memory
      const updated = await User.findByIdAndUpdate(
        user._id,
        { $set: { userId: finalUserId } },
        { new: true, projection: { userId: 1 } }
      );
      finalUserId = updated.userId;
      console.log(`🔧 Persisted missing userId for '${user.username}': ${finalUserId}`);
    }

    // ── Issue JWT ──────────────────────────────────────────────
    // Include the MongoDB _id (as string) so downstream routes can use it
    // directly without a secondary User.findOne lookup.
    const token = jwt.sign(
      { userId: finalUserId, _id: user._id.toString(), role: user.role, instituteName: user.instituteName },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    return res.json({
      success: true,
      token,
      userId:  finalUserId,
      mongoId: user._id.toString(),   // MongoDB _id — use this for createdBy references
      user: {
        name:          user.name,
        username:      user.username,
        email:         user.email,
        role:          user.role,
        instituteName: user.instituteName
      }
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
