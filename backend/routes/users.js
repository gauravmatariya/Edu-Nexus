/**
 * routes/users.js — User-management endpoints.
 *
 * ── Admin APIs (super_admin only) ─────────────────────────────────────────
 *   GET    /api/users            → fetch all users
 *   DELETE /api/users/:id        → delete a user
 *   PUT    /api/users/:id        → update user data / role
 *   PATCH  /api/users/:id/role   → change role only (convenience alias)
 *
 * ── Filter helpers (super_admin) ──────────────────────────────────────────
 *   GET    /api/users/faculty    → all faculty
 *   GET    /api/users/students   → all students
 *
 * ── Self-service (any authenticated user) ─────────────────────────────────
 *   GET    /api/users/me         → own profile
 *   PUT    /api/users/me         → update own profile
 *   PUT    /api/users/me/password→ change own password
 */

const router  = require("express").Router();
const bcrypt  = require("bcryptjs");
const mongoose = require("mongoose");
const { User }                              = require("../models/User");
const { authenticateToken, authorizeRoles, isInstituteAllowed } = require("../middleware/auth");
const cache = require("../config/cache");

const IS_DEV = process.env.NODE_ENV !== "production";

// ───────────────────────── SELF-SERVICE ────────────────────────────────────

const buildAuthenticatedUserLookup = (reqUser = {}) => {
  const orConditions = [];

  if (reqUser._id && mongoose.Types.ObjectId.isValid(reqUser._id)) {
    orConditions.push({ _id: reqUser._id });
  }
  if (reqUser.userId) {
    orConditions.push({ userId: reqUser.userId });
  }

  return orConditions.length ? { $or: orConditions } : null;
};

/**
 * GET /api/users/me — current user's own profile
 */
router.get("/me", authenticateToken, async (req, res) => {
  try {
    if (IS_DEV) {
      console.log("--- DEBUG: get /me ---");
      console.log("Incoming token user (Decoded user):", req.user);
    }

    const cacheKey = `user_me_${req.user.userId}`;
    const cachedUser = cache.get(cacheKey);
    if (cachedUser) return res.json(cachedUser);

    const userLookup = buildAuthenticatedUserLookup(req.user);
    if (IS_DEV) console.log("User lookup query:", userLookup);

    if (!userLookup) {
      return res.status(401).json({ error: "Invalid authenticated user." });
    }

    const user = await User.findOne(userLookup, { password: 0 }).lean();
    if (IS_DEV) console.log("Database response:", user);
    if (!user) {
      if (IS_DEV) console.log("Final API response: 404 User not found.");
      return res.status(404).json({ error: "User not found." });
    }

    cache.set(cacheKey, user, 60);
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch profile." });
  }
});

/**
 * PUT /api/users/me — update own profile
 * Accepts: fullName, instituteName, department, designation, employeeCode, profilePicture, mobile, dateOfBirth
 */
router.put("/me", authenticateToken, async (req, res) => {
  try {
    if (IS_DEV) {
      console.log("--- DEBUG: put /me ---");
      console.log("Incoming token user (Decoded user):", req.user);
    }
    const userLookup = buildAuthenticatedUserLookup(req.user);
    if (IS_DEV) console.log("User lookup query:", userLookup);

    if (!userLookup) {
      return res.status(401).json({ error: "Invalid authenticated user." });
    }

    const user = await User.findOne(userLookup);
    if (IS_DEV) console.log("Database response:", user);
    if (!user) {
      if (IS_DEV) console.log("Final API response: 404 User not found.");
      return res.status(404).json({ error: "User not found." });
    }

    const body = req.body;

    // Build explicit $set — only update fields that were actually sent
    const $set = {};
    if (body.fullName     !== undefined) $set.name          = String(body.fullName).trim();
    if (body.name         !== undefined) $set.name          = String(body.name).trim();
    if (body.instituteName !== undefined) $set.instituteName = String(body.instituteName).trim();
    // Support legacy key 'institute' from older frontend versions
    if (body.institute    !== undefined && !$set.instituteName) $set.instituteName = String(body.institute).trim();
    if (body.mobile       !== undefined) $set.mobile        = String(body.mobile).trim();
    if (body.dateOfBirth  !== undefined && body.dateOfBirth) $set.dob = new Date(body.dateOfBirth);
    if (body.dob          !== undefined && body.dob) $set.dob = new Date(body.dob);

    // Extra profile fields stored with schema `strict:false` via Mixed-type passthrough
    if (body.department    !== undefined) $set.department    = String(body.department).trim();
    if (body.designation   !== undefined) $set.designation   = String(body.designation).trim();
    if (body.employeeCode  !== undefined) $set.employeeCode  = String(body.employeeCode).trim();
    if (body.profilePicture !== undefined) $set.profilePicture = body.profilePicture;

    const updated = await User.findByIdAndUpdate(
      user._id,
      { $set },
      { new: true, strict: false, select: '-password' }
    );

    // Invalidate cached /me profile
    cache.invalidatePrefix(`user_me_${req.user.userId}`);

    res.json(updated);
  } catch (err) {
    console.error("Profile update error:", err.message);
    res.status(500).json({ error: "Failed to update profile." });
  }
});

/**
 * PUT /api/users/me/password — change own password
 */
router.put("/me/password", authenticateToken, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: "Both oldPassword and newPassword are required." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters." });
    }

    const user = await User.findOne({ _id: req.user._id });
    if (!user) return res.status(404).json({ error: "User not found." });

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) return res.status(401).json({ error: "Current password is incorrect." });

    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();
    res.json({ message: "Password updated successfully." });
  } catch (err) {
    res.status(500).json({ error: "Failed to change password." });
  }
});

// ───────────────────────── ADMIN-ONLY ──────────────────────────────────────

/**
 * POST /api/users — create a user (super_admin only)
 *
 * Accepts: name, username, email, mobile, password, role, instituteName
 * Reuses existing hashing and uniqueness logic.
 * NOTE: This is the endpoint called by the frontend admin "Create New User" modal.
 *       The public self-registration flow uses POST /signup instead.
 */
router.post(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin", "university_admin"),
  async (req, res) => {
    try {
      const { name: rawName, fullName, username, email, mobile, password, role, instituteName, dob, enrollment_no, department } = req.body;
      const name = (rawName || fullName || "").trim();

      if (!name || !username || !password || !role) {
        return res.status(400).json({ error: "name, username, password, and role are required." });
      }

      const allowedRoles = ["student", "faculty", "institute_admin", "university_admin", "admin"];
      if (!allowedRoles.includes(role)) {
        return res.status(400).json({ error: `Invalid role. Must be one of: ${allowedRoles.join(", ")}` });
      }

      // Department validation for faculty
      const VALID_DEPARTMENTS = ["CE", "IT", "Civil"];
      if (role === "faculty") {
        if (!department || !String(department).trim()) {
          return res.status(400).json({ error: "Department is required for faculty users." });
        }
        if (!VALID_DEPARTMENTS.includes(String(department).trim())) {
          return res.status(400).json({ error: `Invalid department. Must be one of: ${VALID_DEPARTMENTS.join(", ")}` });
        }
      }

      // Institute admins can only create users for their own institute
      const resolvedInstitute =
        req.user.role === "institute_admin" ? req.user.instituteName : (instituteName || "");

      // Uniqueness checks
      const [usernameExists, emailExists] = await Promise.all([
        User.findOne({ username: username.trim().toLowerCase() }),
        email ? User.findOne({ email: email.trim().toLowerCase() }) : Promise.resolve(null),
      ]);
      if (usernameExists) return res.status(409).json({ error: "Username is already taken." });
      if (emailExists)   return res.status(409).json({ error: "Email is already registered." });

      if (enrollment_no && enrollment_no.trim()) {
        const enrollExists = await User.findOne({ enrollment_no: enrollment_no.trim() });
        if (enrollExists) return res.status(409).json({ error: "Enrollment number already exists." });
      }

      const hashedPassword = await bcrypt.hash(password, 12);

      const newUser = await User.create({
        name:          name.trim(),
        username:      username.trim().toLowerCase(),
        email:         email ? email.trim().toLowerCase() : undefined,
        mobile:        mobile ? mobile.trim() : undefined,
        dob:           dob ? new Date(dob) : undefined,
        enrollment_no: enrollment_no ? enrollment_no.trim() : undefined,
        password:      hashedPassword,
        role,
        instituteName: resolvedInstitute,
        department:    (role === "faculty" && department) ? String(department).trim() : "",
        created_at:    new Date(),
      });

      return res.status(201).json({
        success: true,
        message: "User created successfully.",
        userId:  newUser.userId,
      });
    } catch (err) {
      if (err.code === 11000) {
        const field = Object.keys(err.keyPattern || {})[0] || "field";
        return res.status(409).json({ error: `${field.charAt(0).toUpperCase() + field.slice(1)} already exists.` });
      }
      console.error("Admin createUser error:", err.message);
      return res.status(500).json({ error: "Failed to create user." });
    }
  }
);

/**
 * GET /api/users/faculty
 * Access: super_admin, institute_admin, university_admin
 * Optional: ?department=CE  — filter by department
 */

router.get(
  "/faculty",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin", "university_admin"),
  async (req, res) => {
    try {
      let query = { role: "faculty" };
      if (req.user.role === "institute_admin") {
        query.instituteName = req.user.instituteName;
      }
      // Optional department filter
      if (req.query.department) {
        query.department = req.query.department;
      }
      const users = await User.find(query, { password: 0 }).sort({ created_at: -1 }).lean();
      res.json({ success: true, data: users });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch faculty." });
    }
  }
);

/**
 * GET /api/users/faculty/departments
 * Returns distinct department values for faculty in the caller's institute.
 * Access: super_admin, institute_admin, university_admin
 */
router.get(
  "/faculty/departments",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin", "university_admin"),
  async (req, res) => {
    try {
      let query = { role: "faculty" };
      if (req.user.role === "institute_admin") {
        query.instituteName = req.user.instituteName;
      } else if (req.query.instituteName) {
        query.instituteName = req.query.instituteName;
      }
      const departments = await User.distinct("department", query);
      // Filter out empty strings, sort alphabetically
      const sorted = departments.filter(d => d && d.trim()).sort();
      res.json({ success: true, data: sorted });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch departments." });
    }
  }
);

/**
 * GET /api/users/students
 * Access: super_admin
 */
router.get(
  "/students",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin", "university_admin"),
  async (req, res) => {
    try {
      let query = { role: "student" };
      if (req.user.role === "institute_admin") {
        query.instituteName = req.user.instituteName;
      }
      const users = await User.find(query, { password: 0 }).sort({ created_at: -1 }).lean();
      res.json({ success: true, data: users });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch students." });
    }
  }
);

/**
 * GET /api/users — fetch ALL users (super_admin only)
 * Supports: ?page=1&limit=50&role=student|faculty
 */
router.get(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin", "university_admin"),
  async (req, res) => {
    try {
      const page  = Math.max(1, parseInt(req.query.page)  || 1);
      const limit = Math.min(200, parseInt(req.query.limit) || 50);
      const skip  = (page - 1) * limit;

      const query = {};
      if (req.query.role) query.role = req.query.role;
      if (req.user.role === "institute_admin") {
        query.instituteName = req.user.instituteName;
      }

      const [users, total] = await Promise.all([
        User.find(query, { password: 0 })
          .sort({ created_at: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(query)
      ]);

      res.json({
        success:    true,
        data:       users,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch users." });
    }
  }
);

/**
 * PUT /api/users/:id — update any user's data (super_admin / institute_admin)
 * Can update: name, email, mobile, dob, enrollment_no, role
 * Cannot:   change password here (use dedicated endpoint), elevate to super_admin
 */
router.put(
  "/:id",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin"),
  async (req, res) => {
    try {
      const target = await User.findById(req.params.id);
      if (!target) return res.status(404).json({ error: "User not found." });

      if (target.role === "super_admin") {
        return res.status(403).json({ error: "Cannot modify the Super Admin account." });
      }

      // institute_admin can only manage users from their own institute
      if (req.user.role === "institute_admin" && !isInstituteAllowed(req, target.instituteName)) {
        return res.status(403).json({ error: "You can only manage users from your own institute." });
      }

      // Allowed update fields
      const allowed = ["name", "email", "mobile", "dob", "enrollment_no", "role", "department"];
      const updates = {};
      for (const field of allowed) {
        if (req.body[field] !== undefined) updates[field] = req.body[field];
      }

      // Role constraint — no one can be elevated to super_admin via this API
      if (updates.role === "super_admin") {
        return res.status(400).json({ error: "Cannot assign role 'super_admin' via this API." });
      }

      const updated = await User.findByIdAndUpdate(
        req.params.id,
        updates,
        { new: true, runValidators: true, select: "-password" }
      );

      res.json({ success: true, message: "User updated successfully.", user: updated });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: "A user with that value already exists." });
      }
      res.status(500).json({ error: "Failed to update user." });
    }
  }
);

/**
 * PATCH /api/users/:id/role — change role only (super_admin / institute_admin)
 */
router.patch(
  "/:id/role",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin"),
  async (req, res) => {
    try {
      const { role } = req.body;
      const validRoles = ["student", "faculty"];
      if (!validRoles.includes(role)) {
        return res.status(400).json({ error: `Role must be one of: ${validRoles.join(", ")}` });
      }

      const target = await User.findById(req.params.id);
      if (!target)                       return res.status(404).json({ error: "User not found." });
      if (target.role === "super_admin") return res.status(403).json({ error: "Cannot change Super Admin role." });

      // institute_admin can only manage users from their own institute
      if (req.user.role === "institute_admin" && !isInstituteAllowed(req, target.instituteName)) {
        return res.status(403).json({ error: "You can only manage users from your own institute." });
      }

      target.role = role;
      await target.save();

      res.json({ success: true, message: "Role updated successfully.", role: target.role });
    } catch (err) {
      res.status(500).json({ error: "Failed to update role." });
    }
  }
);

/**
 * DELETE /api/users/:id — delete a user (super_admin / institute_admin for own institute)
 * Cannot delete themselves or another super_admin.
 */
router.delete(
  "/:id",
  authenticateToken,
  authorizeRoles("super_admin", "institute_admin"),
  async (req, res) => {
    try {
      const target = await User.findById(req.params.id);
      if (!target) return res.status(404).json({ error: "User not found." });

      if (target.role === "super_admin") {
        return res.status(403).json({ error: "The Super Admin account cannot be deleted." });
      }

      // institute_admin can only delete users from their own institute
      if (req.user.role === "institute_admin" && !isInstituteAllowed(req, target.instituteName)) {
        return res.status(403).json({ error: "You can only delete users from your own institute." });
      }

      await User.findByIdAndDelete(req.params.id);
      res.json({ success: true, message: "User deleted successfully." });
    } catch (err) {
      res.status(500).json({ error: "Failed to delete user." });
    }
  }
);

module.exports = router;
