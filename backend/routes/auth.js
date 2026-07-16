const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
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
      instituteName,
      department
    } = req.body;

    // ── Admin role block — must be FIRST, before any other check ──────
    // Reject any attempt to register as an administrator via the public
    // signup endpoint. This guard runs server-side and cannot be bypassed
    // by modifying the frontend, using Postman, curl, or any API client.
    const adminRoles = ["super_admin", "university_admin", "institute_admin", "admin"];
    if (adminRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Administrator accounts cannot be created through public registration. Contact your system administrator."
      });
    }

    // ── Role whitelist — only student and faculty allowed publicly ──────
    const allowedRoles = ["student", "faculty"];
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Role must be 'student' or 'faculty'."
      });
    }

    // ── Predefined Institute Validation ─────────────────────────────
    const validInstitutes = ["UVPCE", "BSPP", "VMPatel"];
    if (instituteName && !validInstitutes.includes(instituteName)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute selected. Must be one of: UVPCE, BSPP, VMPatel"
      });
    }

    if (!instituteName) {
      return res.status(400).json({ success: false, message: "Please specify an institute." });
    }

    // ── Department validation for faculty ──────────────────────────────
    const VALID_DEPARTMENTS = ["CE", "IT", "Civil"];
    if (role === "faculty") {
      if (!department || !department.trim()) {
        return res.status(400).json({ success: false, message: "Department is required for faculty." });
      }
      if (!VALID_DEPARTMENTS.includes(department.trim())) {
        return res.status(400).json({
          success: false,
          message: `Invalid department. Must be one of: ${VALID_DEPARTMENTS.join(", ")}`
        });
      }
    }

    // ── Required field validation ──────────────────────────────────
    if (!name || !username || !email || !password || !role) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing: name, username, email, password, role."
      });
    }

    // ── Uniqueness checks ──────────────────────────────────────────
    const [emailExists, usernameExists] = await Promise.all([
      User.findOne({ email: email.toLowerCase() }),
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
      name: name.trim(),
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      mobile: mobile ? mobile.trim() : undefined,
      dob: dob ? new Date(dob) : undefined,
      enrollment_no: enrollment_no ? enrollment_no.trim() : undefined,
      password: hashedPassword,
      role,
      instituteName: instituteName ? instituteName.trim() : "",
      department: (role === "faculty" && department) ? department.trim() : "",
      created_at: new Date()
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      userId: newUser.userId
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
 * - Look up user by username
 * - Verify password with plain text fallback or bcrypt
 * - Return JWT + user info (_id, role, instituteName)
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

    // ── Find by username (normalize to lowercase — schema stores lowercase) ──
    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password."
      });
    }

    // ── Verify password (bcrypt only — all passwords are hashed) ─────────────
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid password"
      });
    }

    // ── Persist userId to DB if Mongoose only generated it in-memory ──
    //
    // Legacy admin accounts were inserted directly into MongoDB before the
    // schema-level userId default existed. Hydrating those rows applies a
    // temporary default value on the Mongoose document; $isDefault("userId")
    // tells us it was not actually stored in MongoDB.
    let finalUserId = user.userId;
    const isDefaultUserId =
      typeof user.$isDefault === "function" && user.$isDefault("userId");

    if (!finalUserId || isDefaultUserId) {
      finalUserId = finalUserId || crypto.randomUUID();
      await User.updateOne(
        { _id: user._id },
        { $set: { userId: finalUserId } }
      );
      user.userId = finalUserId;
      console.log(`🔧 Persisted missing userId for '${user.username}': ${finalUserId}`);
    }

    // ── Issue JWT ──────────────────────────────────────────────
    const token = jwt.sign(
      { userId: finalUserId, _id: user._id.toString(), role: user.role, instituteName: user.instituteName, username: user.username },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    return res.json({
      success: true,
      token,
      _id: user._id.toString(),
      role: user.role,
      instituteName: user.instituteName || "",
      userId: finalUserId,
      mongoId: user._id.toString(),
      user: {
        _id: user._id.toString(),
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        instituteName: user.instituteName || ""
      }
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
