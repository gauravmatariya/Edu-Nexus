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
// GET /api/users
// ---------------------------------------------------------------------------
router.get(
  "/",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  async (req, res) => {
    try {
      // Admins see only faculty and students; super_admin sees everyone
      const query =
        req.user.role === "admin"
          ? { role: { $in: ["faculty", "student"] } }
          : {};

      const users = await User.find(query, { passwordHash: 0 }).sort({ createdAt: -1 });
      res.json(users);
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
