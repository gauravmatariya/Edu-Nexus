/**
 * routes/modules.js — Module CRUD with role-based filtering.
 *
 * GET    /api/modules                — list modules filtered by caller's role
 * POST   /api/modules               — create custom module (super_admin only)
 * PUT    /api/modules/:id           — edit custom module (super_admin only)
 * DELETE /api/modules/:id           — delete custom module (super_admin only)
 * PUT    /api/modules/:id/role-access — update role_access on any module (super_admin only)
 */

const router = require("express").Router();
const { Module } = require("../models/Module");
const { authenticateToken, authorizeRoles } = require("../middleware/auth");

// ── GET all modules (filtered by role) ─────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { role } = req.user;
    let query = {};

    // Admin and super_admin see everything
    // Faculty and student only see modules they have access to
    if (role !== "super_admin" && role !== "admin") {
      query.role_access = role;
    }

    const modules = await Module.find(query).sort({ isDefault: -1, createdAt: 1 });
    res.json(modules);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch modules" });
  }
});

// ── POST create custom module (super_admin only) ───────────────────────────
router.post("/", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const { name, icon, fields, role_access } = req.body;
    if (!name || !fields || !fields.length) {
      return res.status(400).json({ error: "Module name and fields are required" });
    }

    const moduleId = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "");
    const sheetSection = name;

    const exists = await Module.findOne({ moduleId });
    if (exists) return res.status(409).json({ error: "Module with this name already exists" });

    const mod = await Module.create({
      moduleId,
      name,
      icon: icon || "📋",
      sheetSection,
      fields,
      isDefault: false,
      createdBy: req.user.userId,
      role_access: Array.isArray(role_access) && role_access.length > 0
        ? role_access
        : ["faculty", "student"],
    });

    res.status(201).json(mod);
  } catch (err) {
    res.status(500).json({ error: "Failed to create module: " + err.message });
  }
});

// ── PUT update custom module (super_admin only) ────────────────────────────
router.put("/:id", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id);
    if (!mod) return res.status(404).json({ error: "Module not found" });
    if (mod.isDefault) return res.status(403).json({ error: "Cannot edit default modules" });

    const { name, icon, fields, role_access } = req.body;
    if (name) { mod.name = name; mod.sheetSection = name; }
    if (icon) mod.icon = icon;
    if (fields) mod.fields = fields;
    if (Array.isArray(role_access)) mod.role_access = role_access;
    await mod.save();

    res.json(mod);
  } catch (err) {
    res.status(500).json({ error: "Failed to update module" });
  }
});

// ── PUT update role_access on ANY module (super_admin only) ────────────────
// This endpoint allows changing role_access even on default modules
// without modifying the module's fields or structure.
router.put("/:id/role-access", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id);
    if (!mod) return res.status(404).json({ error: "Module not found" });

    const { role_access } = req.body;
    if (!Array.isArray(role_access) || role_access.length === 0) {
      return res.status(400).json({ error: "role_access must be a non-empty array" });
    }

    const validRoles = ["faculty", "student", "admin", "super_admin"];
    const invalid = role_access.filter(r => !validRoles.includes(r));
    if (invalid.length > 0) {
      return res.status(400).json({ error: `Invalid roles: ${invalid.join(", ")}` });
    }

    mod.role_access = role_access;
    await mod.save();
    res.json(mod);
  } catch (err) {
    res.status(500).json({ error: "Failed to update role access" });
  }
});

// ── DELETE custom module (super_admin only) ────────────────────────────────
router.delete("/:id", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id);
    if (!mod) return res.status(404).json({ error: "Module not found" });
    if (mod.isDefault) return res.status(403).json({ error: "Cannot delete default modules" });

    await Module.findByIdAndDelete(req.params.id);
    res.json({ message: "Module deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete module" });
  }
});

module.exports = router;
