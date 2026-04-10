/**
 * routes/users.js — User management endpoints (Admin / Super Admin only).
 *
 * GET    /api/users             — list users visible to the current admin role
 * POST   /api/users             — create a new user
 * DELETE /api/users/:id         — delete a user
 * PATCH  /api/users/:id/role    — change a user's role (super_admin only)
 */

const router = require("express").Router();
const bcrypt = require("bcryptjs");

const { User }                               = require("../models/User");
const { authenticateToken, authorizeRoles }  = require("../middleware/auth");

// ---------------------------------------------------------------------------
// GET /api/users/me — current user's own profile
// ---------------------------------------------------------------------------
router.get(
  "/me",
  authenticateToken,
  async (req, res) => {
    try {
      const user = await User.findById(req.user.userId, { passwordHash: 0 });
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json(user);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch profile" });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/users/me — update own profile
// ---------------------------------------------------------------------------
router.put(
  "/me",
  authenticateToken,
  async (req, res) => {
    try {
      const user = await User.findById(req.user.userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      // Allowed fields for self-update
      const { fullName, institute, department, designation, employeeCode, profilePicture } = req.body;

      if (fullName !== undefined)       { user.fullName = fullName.trim(); user.displayName = fullName.trim(); }
      if (institute !== undefined)      user.institute = institute.trim();
      if (department !== undefined)     user.department = department.trim();
      if (profilePicture !== undefined) user.profilePicture = profilePicture;

      // Role-specific fields — only allow if role matches
      if (["faculty", "admin", "super_admin"].includes(user.role)) {
        if (designation !== undefined)  user.designation = designation.trim();
        if (employeeCode !== undefined) user.employeeCode = employeeCode.trim();
      }

      await user.save();
      const updated = user.toObject();
      delete updated.passwordHash;
      res.json(updated);
    } catch (err) {
      console.error("PUT /api/users/me error:", err.message);
      res.status(500).json({ error: "Failed to update profile" });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/users/me/password — change own password
// ---------------------------------------------------------------------------
router.put(
  "/me/password",
  authenticateToken,
  async (req, res) => {
    try {
      const { oldPassword, newPassword } = req.body;

      if (!oldPassword || !newPassword) {
        return res.status(400).json({ error: "Old password and new password are required" });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters" });
      }

      const user = await User.findById(req.user.userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      const isMatch = await bcrypt.compare(oldPassword, user.passwordHash);
      if (!isMatch) {
        return res.status(401).json({ error: "Current password is incorrect" });
      }

      user.passwordHash = await bcrypt.hash(newPassword, 10);
      await user.save();

      res.json({ message: "Password updated successfully" });
    } catch (err) {
      console.error("PUT /api/users/me/password error:", err.message);
      res.status(500).json({ error: "Failed to change password" });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/users/me/deactivate — soft-delete own account
// ---------------------------------------------------------------------------
router.put(
  "/me/deactivate",
  authenticateToken,
  async (req, res) => {
    try {
      const user = await User.findById(req.user.userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      if (user.role === "super_admin") {
        return res.status(403).json({ error: "Super Admin account cannot be deactivated" });
      }

      user.isActive = false;
      await user.save();

      res.json({ message: "Account deactivated successfully" });
    } catch (err) {
      console.error("PUT /api/users/me/deactivate error:", err.message);
      res.status(500).json({ error: "Failed to deactivate account" });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/users/:id — edit user (super_admin only)
// ---------------------------------------------------------------------------
router.put(
  "/:id",
  authenticateToken,
  authorizeRoles("super_admin"),
  async (req, res) => {
    try {
      const updates = { ...req.body };
      delete updates.passwordHash;
      delete updates.password;
      delete updates._id;

      const user = await User.findByIdAndUpdate(
        req.params.id,
        updates,
        { new: true, runValidators: true, select: "-passwordHash" }
      );
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json(user);
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: "Duplicate field value" });
      }
      res.status(500).json({ error: "Error updating user" });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/users/faculty
// ---------------------------------------------------------------------------
router.get(
  "/faculty",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const users = await User.find({ role: "faculty" }, { passwordHash: 0 }).sort({ createdAt: -1 });
      res.json({ data: users });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch faculty" });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/users/students
// ---------------------------------------------------------------------------
router.get(
  "/students",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const query = { role: "student" };
      if (req.query.status === "active") query.isActive = true;
      if (req.query.status === "inactive") query.isActive = false;

      const users = await User.find(query, { passwordHash: 0 }).sort({ createdAt: -1 });
      res.json({ data: users });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch students" });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/users
// ---------------------------------------------------------------------------
router.get(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 50;
      const skip = (page - 1) * limit;

      // Admins see only faculty and students; super_admin sees everyone
      const query =
        req.user.role === "admin"
          ? { role: { $in: ["faculty", "student"] } }
          : {};

      const users = await User.find(query, { passwordHash: 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await User.countDocuments(query);
      
      res.json({
        data: users,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch users" });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/users
// ---------------------------------------------------------------------------
router.post(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const { username, password, role, fullName, email, mobile, dateOfBirth, enrollmentNumber } =
        req.body;

      // RBAC creation rules
      if (req.user.role === "admin" && ["admin", "super_admin"].includes(role)) {
        return res.status(403).json({ error: "Admins cannot create other admins or super admins." });
      }
      if (req.user.role === "super_admin" && role === "super_admin") {
        return res.status(403).json({ error: "There can be only one super admin." });
      }

      if (!username || !password || !role) {
        return res.status(400).json({ error: "Username, password and role are required" });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const newUser = await User.create({
        username:         username.trim().toLowerCase(),
        passwordHash,
        role,
        fullName:         fullName?.trim(),
        displayName:      fullName?.trim(),
        email:            email?.trim().toLowerCase(),
        mobile:           mobile?.replace(/\s/g, ""),
        dateOfBirth,
        enrollmentNumber: enrollmentNumber?.trim(),
        createdBy:        req.user.userId,
        isSeeded:         false,
      });

      res.status(201).json({
        message: "User created successfully",
        user: { username: newUser.username, role: newUser.role },
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: "User already exists with those unique credentials" });
      }
      res.status(500).json({ error: "Error creating user" });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/users/:id
// ---------------------------------------------------------------------------
router.delete(
  "/:id",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      const target = await User.findById(req.params.id);
      if (!target) return res.status(404).json({ error: "User not found" });

      if (req.user.role === "admin" && ["admin", "super_admin"].includes(target.role)) {
        return res.status(403).json({ error: "Admins cannot delete other admins or super admins." });
      }
      if (target.role === "super_admin") {
        return res.status(403).json({ error: "Super Admin cannot be deleted." });
      }

      await User.findByIdAndDelete(req.params.id);
      res.json({ message: "User deleted successfully" });
    } catch (err) {
      res.status(500).json({ error: "Error deleting user" });
    }
  }
);

// ---------------------------------------------------------------------------
// PATCH /api/users/:id/role
// ---------------------------------------------------------------------------
router.patch(
  "/:id/role",
  authenticateToken,
  authorizeRoles("super_admin"),
  async (req, res) => {
    try {
      const { role } = req.body;
      if (!["admin", "faculty", "student"].includes(role)) {
        return res.status(400).json({ error: "Invalid role specified." });
      }

      const target = await User.findById(req.params.id);
      if (!target) return res.status(404).json({ error: "User not found" });

      if (target.role === "super_admin") {
        return res.status(403).json({ error: "Cannot change the Super Admin role." });
      }

      target.role = role;
      await target.save();

      res.json({ message: "User role updated successfully", role: target.role });
    } catch (err) {
      res.status(500).json({ error: "Error updating user role" });
    }
  }
);

module.exports = router;
