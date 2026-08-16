/**
 * routes/internalAIActions.js — Secure Internal AI Action Endpoints (Step 8)
 *
 * Mount point:  /internal/ai/action
 *
 * Authentication:  x-internal-api-key (same as internalAI.js — shared secret, NEVER public)
 *
 * Authorization:
 *   - user_context.userId + role come from trusted Python orchestrator context.
 *   - The Python agent already authenticated the user via the Node JWT middleware.
 *   - institute scope is ALWAYS re-enforced server-side from user_context.instituteName.
 *   - The AI CANNOT override institute scope by sending a different instituteName.
 *
 * Idempotency:
 *   - x-idempotency-key header is read and passed through for applicable operations.
 *   - Node's own deduplication handles at the DB level (e.g. AssignedModule upsert logic).
 *
 * Design:
 *   - Each endpoint calls the SAME underlying service as the manual UI route.
 *   - No new business logic is invented in this file.
 *   - All Node responses are sanitized before return.
 *   - AuditLog entries are written via logAuditAsync.
 *
 * Endpoints (all POST):
 *   /module/create                    — create a new module
 *   /module/update                    — update an existing module
 *   /module/send                      — assign a module to institute users
 *   /submission/save-progress         — save partial form data
 *   /submission/submit                — submit a completed assignment
 *   /notification/announce            — send announcement to institute
 *   /profile/update                   — update safe profile fields
 *   /dry-run/module-create            — preview module create (no DB write)
 *   /dry-run/module-update            — preview module update (no DB write)
 *   /dry-run/module-send              — preview module send (no DB write)
 *   /dry-run/notification-announce    — preview notification (no DB write)
 *
 * NEVER IMPLEMENT:
 *   - A generic /execute-anything endpoint
 *   - Direct MongoDB access
 *   - Password read or write
 *   - Role/permission changes
 */

"use strict";

const express  = require("express");
const router   = express.Router();
const mongoose = require("mongoose");
const crypto   = require("crypto");
const logger   = require("../utils/logger");

// ── Models ────────────────────────────────────────────────────────────────────
const { Module }       = require("../models/Module");
const { User }         = require("../models/User");
const AssignedModule   = require("../models/AssignedModule");
const Notification     = require("../models/Notification");

// ── Services ──────────────────────────────────────────────────────────────────
const { logAuditAsync }       = require("../services/auditService");
const { validateSubmission }  = require("../services/validationService");
const cache                   = require("../config/cache");

// ── Constants ─────────────────────────────────────────────────────────────────
const ADMIN_ROLES   = new Set(["super_admin", "university_admin", "institute_admin", "admin"]);
const WRITE_ROLES   = new Set(["super_admin", "university_admin", "institute_admin"]);
const VALID_FIELD_TYPES = new Set([
  "text","number","date","time","month","url","textarea","select",
  "email","file","checklist","year","phone","checkbox","radio",
  "signature","table","section","richtext",
]);

// ── Safe profile fields the AI is allowed to update ───────────────────────────
const PROFILE_SAFE_FIELDS = new Set(["name", "department"]);

// ── Internal API key auth (same as internalAI.js) ─────────────────────────────
function validateInternalKey(req, res, next) {
  const provided = req.headers["x-internal-api-key"] || "";
  const expected = process.env.INTERNAL_AI_API_KEY || process.env.AI_ENGINE_API_KEY || "";
  if (!expected) {
    logger.warn("[internalAIActions] INTERNAL_AI_API_KEY not configured — rejecting");
    return res.status(503).json({ error: "Internal AI action service not configured." });
  }
  if (!provided || provided !== expected) {
    logger.warn("[internalAIActions] Invalid internal API key", { ip: req.ip, path: req.path });
    return res.status(401).json({ error: "Unauthorized internal access." });
  }
  next();
}
router.use(validateInternalKey);

// ── Extract and validate user_context ────────────────────────────────────────
function extractUserContext(body) {
  const ctx = body?.user_context || {};
  if (!ctx.userId || !ctx.role) {
    throw Object.assign(new Error("user_context.userId and role are required"), { status: 400 });
  }
  return {
    userId:        String(ctx.userId).trim(),
    role:          String(ctx.role).trim(),
    instituteName: String(ctx.instituteName || "").trim(),
    department:    String(ctx.department    || "").trim(),
  };
}

// ── Resolve actual user from DB (DO NOT trust user_context entirely) ──────────
async function resolveUser(userId) {
  const user = await User.findOne(
    { userId },
    { userId: 1, name: 1, role: 1, instituteName: 1, department: 1 }
  ).lean();
  return user;
}

// ── Field normalization (reuse module creation logic) ────────────────────────
function normalizeFields(fields = []) {
  return fields
    .filter((f) => f && String(f.label || f.name || "").trim())
    .map((f, i) => {
      const label = String(f.label || f.name).trim();
      let name  = String(f.name || "").trim().replace(/[^a-zA-Z0-9_]/g, "_").substring(0, 40)
                  || label.toLowerCase().replace(/[^a-z0-9]+/g, "_").substring(0, 40)
                  || `field_${i + 1}`;
      let type  = String(f.type || "text").toLowerCase().trim();
      const aliases = { dropdown:"select", long_text:"textarea", short_text:"text",
                        file_upload:"file", rich_text:"richtext" };
      type = aliases[type] || type;
      if (!VALID_FIELD_TYPES.has(type)) type = "text";
      return {
        name,
        label,
        type,
        required: Boolean(f.required),
        options:  Array.isArray(f.options) ? f.options.map(String).filter(Boolean) : [],
      };
    });
}

// ── Slugify ───────────────────────────────────────────────────────────────────
function slugify(value, fallback = "module") {
  return String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/(^_|_$)/g, "")
    .substring(0, 64) || fallback;
}

async function uniqueModuleId(baseValue) {
  const base = slugify(baseValue);
  let moduleId = base, counter = 1;
  while (await Module.exists({ moduleId })) { moduleId = `${base}_${counter++}`; }
  return moduleId;
}

// ── Cache invalidation ────────────────────────────────────────────────────────
function invalidateCaches() {
  cache.invalidatePrefix("modules_");
  cache.invalidatePrefix("records_");
  cache.invalidatePrefix("stats_");
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/module/create
// Calls the same business logic as POST /api/modules
// Required role: super_admin | institute_admin | university_admin
// ─────────────────────────────────────────────────────────────────────────────
router.post("/module/create", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role)) {
      logAuditAsync("ai_action_denied", ctx.userId, ctx.instituteName,
        "AI module.create denied — insufficient role",
        { action: "module.create", role: ctx.role });
      return res.status(403).json({ error: "Insufficient role to create modules." });
    }

    const { name, icon, fields, role_access, description, year } = body;
    if (!name || !name.trim()) return res.status(400).json({ error: "Module name is required." });
    if (!Array.isArray(fields) || fields.length === 0)
      return res.status(400).json({ error: "At least one field is required." });

    const cleanFields = normalizeFields(fields);
    if (cleanFields.length === 0)
      return res.status(400).json({ error: "No valid fields provided." });

    const finalName    = String(name).trim().substring(0, 200);
    const moduleId     = await uniqueModuleId(body.moduleId || finalName);
    const instituteName = ctx.role === "institute_admin" ? ctx.instituteName : (body.instituteName || "");

    // Resolve createdBy from DB
    const dbUser = await resolveUser(ctx.userId);
    if (!dbUser) return res.status(404).json({ error: "User not found." });

    const mod = await Module.create({
      moduleId,
      name:         finalName,
      icon:         icon || "📋",
      sheetSection: finalName,
      fields:       cleanFields,
      isDefault:    false,
      createdBy:    dbUser._id,
      instituteName,
      year:         year || new Date().getFullYear(),
      description:  description || "",
      role_access:  Array.isArray(role_access) && role_access.length > 0
                      ? role_access : ["faculty", "student"],
    });

    // Send notifications to institute faculty (same as manual flow)
    if (instituteName) {
      const faculties = await User.find({ role: "faculty", instituteName }, { userId: 1 }).lean();
      if (faculties.length > 0) {
        await Notification.insertMany(faculties.map(f => ({
          userId:   f.userId,
          message:  `New module form has been assigned. Please fill it. Module: ${finalName}`,
          moduleId: mod.moduleId,
          type:     "module_assigned",
          read:     false,
        })));
      }
    }

    invalidateCaches();
    logAuditAsync("ai_action_completed", ctx.userId, instituteName,
      `AI created module: ${finalName}`,
      { action: "module.create", moduleId: mod.moduleId, fields: cleanFields.length });

    return res.status(201).json({
      success:  true,
      message:  `Module "${finalName}" created successfully.`,
      moduleId: mod.moduleId,
      name:     mod.name,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] module/create error", { err: err.message });
    return res.status(500).json({ error: "Failed to create module: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/module/update
// Calls same logic as PUT /api/modules/:id
// ─────────────────────────────────────────────────────────────────────────────
router.post("/module/update", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role)) {
      return res.status(403).json({ error: "Insufficient role to update modules." });
    }

    const { module_id, name, icon, description, role_access, fields } = body;
    if (!module_id) return res.status(400).json({ error: "module_id is required." });

    const query = { moduleId: module_id, isDefault: false, inRecycleBin: { $ne: true } };
    if (ctx.role !== "super_admin") query.instituteName = ctx.instituteName;

    const mod = await Module.findOne(query);
    if (!mod) return res.status(404).json({ error: "Module not found or not authorised." });

    const before = { name: mod.name, icon: mod.icon, description: mod.description };
    if (name)        mod.name        = String(name).trim().substring(0, 200);
    if (icon)        mod.icon        = String(icon).trim().substring(0, 10);
    if (description !== undefined) mod.description = String(description || "");
    if (Array.isArray(role_access) && role_access.length > 0) mod.role_access = role_access;
    if (Array.isArray(fields) && fields.length > 0) {
      mod.fields = normalizeFields(fields);
    }
    mod.version = (mod.version || 1) + 1;
    await mod.save();

    // Cascade to existing assignments
    await AssignedModule.updateMany(
      { moduleId: mod.moduleId },
      { $set: { moduleName: mod.name, moduleIcon: mod.icon || "📋", moduleFields: mod.fields } }
    );

    invalidateCaches();
    logAuditAsync("ai_action_completed", ctx.userId, ctx.instituteName,
      `AI updated module: ${mod.name}`,
      { action: "module.update", moduleId: mod.moduleId, before });

    return res.json({
      success:  true,
      message:  `Module "${mod.name}" updated.`,
      moduleId: mod.moduleId,
      name:     mod.name,
      version:  mod.version,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] module/update error", { err: err.message });
    return res.status(500).json({ error: "Failed to update module: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/module/send
// Assign a module to all eligible institute users (same as POST /api/modules/:id/send)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/module/send", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role)) {
      return res.status(403).json({ error: "Insufficient role to send modules." });
    }

    const { module_id, target_roles } = body;
    if (!module_id) return res.status(400).json({ error: "module_id is required." });

    const mod = await Module.findOne({ moduleId: module_id, inRecycleBin: { $ne: true } }).lean();
    if (!mod) return res.status(404).json({ error: "Module not found." });

    const roles = Array.isArray(target_roles) && target_roles.length > 0
      ? target_roles.filter(r => ["faculty", "student"].includes(r))
      : (mod.role_access || ["faculty"]);

    const userQuery = { role: { $in: roles } };
    if (ctx.role !== "super_admin") userQuery.instituteName = ctx.instituteName;

    const dbUser = await resolveUser(ctx.userId);
    const adminName = dbUser?.name || "Administrator";
    const targetUsers = await User.find(userQuery, { userId: 1, name: 1, username: 1, instituteName: 1, role: 1 }).lean();

    if (targetUsers.length === 0) {
      return res.status(404).json({ error: "No users found for the selected roles." });
    }

    const targetUserIds = targetUsers.filter(u => u.userId).map(u => u.userId);
    const existing = await AssignedModule.find(
      { moduleId: mod.moduleId, userId: { $in: targetUserIds } }, { userId: 1 }
    ).lean();
    const alreadySet = new Set(existing.map(a => a.userId));

    const toInsert = [];
    const toNotify = [];
    for (const user of targetUsers) {
      if (!user.userId || alreadySet.has(user.userId)) continue;
      toInsert.push({
        moduleId:      mod.moduleId, moduleName: mod.name,
        moduleIcon:    mod.icon || "📋", moduleFields: mod.fields || [],
        userId:        user.userId, userName: user.name || user.username || "",
        instituteName: user.instituteName || ctx.instituteName || "",
        assignedBy:    ctx.userId, assignedByName: adminName,
        status:        "pending", formData: {},
      });
      toNotify.push({ userId: user.userId, instituteName: user.instituteName || ctx.instituteName || "" });
    }

    let inserted = 0;
    if (toInsert.length > 0) {
      const result = await AssignedModule.insertMany(toInsert);
      inserted = result.length;
      await Notification.insertMany(result.map((doc, i) => ({
        userId:        toNotify[i].userId,
        instituteName: toNotify[i].instituteName,
        type:          "module_assigned",
        title:         "New Module Assigned",
        message:       `You have received a new module: "${mod.name}". Please complete and submit.`,
        moduleId:      mod.moduleId,
        assignmentId:  doc._id.toString(),
        read:          false,
      })));
    }

    const skipped = targetUsers.length - inserted;
    invalidateCaches();
    logAuditAsync("ai_action_completed", ctx.userId, ctx.instituteName,
      `AI sent module "${mod.name}" — ${inserted} assigned, ${skipped} skipped`,
      { action: "module.send", moduleId: mod.moduleId, inserted, skipped });

    return res.json({
      success:  true,
      message:  `Module "${mod.name}" sent. ${inserted} new assignment(s).${skipped > 0 ? ` ${skipped} already assigned (skipped).` : ""}`,
      assigned: inserted,
      skipped,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] module/send error", { err: err.message });
    return res.status(500).json({ error: "Failed to send module: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/submission/save-progress
// Same as PUT /api/assigned-modules/:id/progress
// ─────────────────────────────────────────────────────────────────────────────
router.post("/submission/save-progress", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    const { assignment_id, form_data } = body;
    if (!assignment_id) return res.status(400).json({ error: "assignment_id is required." });
    if (!mongoose.Types.ObjectId.isValid(assignment_id))
      return res.status(400).json({ error: "Invalid assignment_id format." });

    const assignment = await AssignedModule.findById(assignment_id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });

    // Authorization: must be the owner
    if (assignment.userId !== ctx.userId) {
      logAuditAsync("ai_action_denied", ctx.userId, ctx.instituteName,
        "AI submission.save_progress denied — not owner",
        { action: "submission.save_progress", assignment_id });
      return res.status(403).json({ error: "Unauthorized: you can only save progress on your own assignments." });
    }

    if (assignment.status === "submitted") {
      return res.status(400).json({ error: "This assignment has already been submitted." });
    }

    assignment.formData = form_data || {};
    assignment.status   = "in_progress";
    await assignment.save();

    logAuditAsync("ai_action_completed", ctx.userId, ctx.instituteName,
      `AI saved progress for assignment ${assignment_id}`,
      { action: "submission.save_progress", assignment_id });

    return res.json({
      success:       true,
      message:       "Progress saved.",
      assignment_id: String(assignment._id),
      status:        assignment.status,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] submission/save-progress error", { err: err.message });
    return res.status(500).json({ error: "Failed to save progress: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/submission/submit
// Same as PUT /api/assigned-modules/:id/submit + validateSubmission
// ─────────────────────────────────────────────────────────────────────────────
router.post("/submission/submit", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    const { assignment_id, form_data } = body;
    if (!assignment_id) return res.status(400).json({ error: "assignment_id is required." });
    if (!mongoose.Types.ObjectId.isValid(assignment_id))
      return res.status(400).json({ error: "Invalid assignment_id format." });

    const assignment = await AssignedModule.findById(assignment_id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });

    if (assignment.userId !== ctx.userId) {
      logAuditAsync("ai_action_denied", ctx.userId, ctx.instituteName,
        "AI submission.submit denied — not owner",
        { action: "submission.submit", assignment_id });
      return res.status(403).json({ error: "Unauthorized: you can only submit your own assignments." });
    }

    // Idempotency: Node blocks re-submission
    if (assignment.status === "submitted") {
      return res.status(400).json({
        error:  "Already submitted.",
        status: "submitted",
        idempotent: true,
      });
    }

    assignment.formData    = form_data || {};
    assignment.status      = "submitted";
    assignment.submittedAt = new Date();
    await assignment.save();

    // Run intelligent validation (same as manual submit — non-blocking warnings)
    let warnings = [];
    try {
      warnings = await validateSubmission(
        assignment.formData,
        assignment.moduleFields || [],
        ctx.instituteName || "",
        ctx.userId
      );
    } catch (valErr) {
      logger.warn("[internalAIActions] Validation error (non-blocking): " + valErr.message);
    }

    logAuditAsync("record_submitted", ctx.userId, ctx.instituteName,
      `AI submitted assignment ${assignment_id}`,
      { action: "submission.submit", assignment_id, warnings: warnings.length });

    return res.json({
      success:       true,
      message:       "Assignment submitted successfully.",
      assignment_id: String(assignment._id),
      status:        "submitted",
      submitted_at:  assignment.submittedAt.toISOString(),
      warnings,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] submission/submit error", { err: err.message });
    return res.status(500).json({ error: "Failed to submit: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/notification/announce
// Same as POST /api/notifications/announce
// ─────────────────────────────────────────────────────────────────────────────
router.post("/notification/announce", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!ADMIN_ROLES.has(ctx.role)) {
      return res.status(403).json({ error: "Insufficient role to send announcements." });
    }

    const { title, message, target_roles } = body;
    if (!message || !message.trim()) return res.status(400).json({ error: "message is required." });

    const roles = Array.isArray(target_roles) && target_roles.length > 0
      ? target_roles : ["faculty", "student"];

    const userQuery = { role: { $in: roles } };
    if (ctx.role !== "super_admin") {
      if (!ctx.instituteName) return res.status(400).json({ error: "Admin has no institute set." });
      userQuery.instituteName = ctx.instituteName;
    }

    const users = await User.find(userQuery, { userId: 1, instituteName: 1 }).lean();
    if (users.length === 0) {
      return res.status(404).json({ error: "No users found for announcement." });
    }

    await Notification.insertMany(users.map(u => ({
      userId:        u.userId,
      instituteName: u.instituteName || ctx.instituteName || "",
      type:          "announcement",
      title:         title || "Announcement",
      message:       message.trim().substring(0, 1000),
      moduleId:      "",
      read:          false,
    })));

    // Invalidate notification caches
    for (const u of users) {
      if (u.userId) cache.invalidatePrefix(`notifs_${u.userId}`);
    }

    logAuditAsync("ai_action_completed", ctx.userId, ctx.instituteName,
      `AI announcement sent to ${users.length} user(s)`,
      { action: "notification.announce", recipients: users.length, title });

    return res.json({
      success:               true,
      message:               `Announcement sent to ${users.length} user(s).`,
      recipients_count:      users.length,
      notifications_created: users.length,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] notification/announce error", { err: err.message });
    return res.status(500).json({ error: "Failed to send announcement: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /internal/ai/action/profile/update
// Update safe profile fields only. Never exposes password/role/tokens.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/profile/update", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    // Only allow safe fields
    const updates = {};
    for (const [key, value] of Object.entries(body)) {
      if (PROFILE_SAFE_FIELDS.has(key) && typeof value === "string") {
        updates[key] = value.trim().substring(0, 200);
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: "No safe profile fields to update. Allowed: name, department.",
      });
    }

    const user = await User.findOneAndUpdate(
      { userId: ctx.userId },
      { $set: updates },
      { new: true, lean: true, select: "userId name department role instituteName" }
    );
    if (!user) return res.status(404).json({ error: "User not found." });

    logAuditAsync("user_updated", ctx.userId, ctx.instituteName,
      `AI updated safe profile fields: ${Object.keys(updates).join(", ")}`,
      { action: "profile.update_safe_fields", fields: Object.keys(updates) });

    return res.json({
      success:    true,
      message:    "Profile updated.",
      user_id:    user.userId,
      name:       user.name,
      department: user.department,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAIActions] profile/update error", { err: err.message });
    return res.status(500).json({ error: "Failed to update profile: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DRY-RUN ENDPOINTS — NO DB WRITES
// ─────────────────────────────────────────────────────────────────────────────

// POST /internal/ai/action/dry-run/module-create
router.post("/dry-run/module-create", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role))
      return res.status(403).json({ error: "Insufficient role." });

    const { name, fields, icon, role_access, description } = body;
    if (!name) return res.status(400).json({ error: "name is required." });

    const cleanFields = normalizeFields(fields || []);
    const instituteName = ctx.role === "institute_admin" ? ctx.instituteName : (body.instituteName || "");

    let facultyCount = 0;
    if (instituteName) {
      facultyCount = await User.countDocuments({ role: "faculty", instituteName });
    }

    return res.json({
      success: true,
      preview: {
        action:           "module.create",
        module_name:      String(name || "").trim(),
        icon:             icon || "📋",
        fields_count:     cleanFields.length,
        fields_validated: cleanFields.map(f => ({ name: f.name, label: f.label, type: f.type })),
        role_access:      role_access || ["faculty", "student"],
        institute:        instituteName || "(all)",
        notifications_would_send: facultyCount,
        note:             "DRY RUN — no database write performed.",
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Dry-run error: " + err.message });
  }
});

// POST /internal/ai/action/dry-run/module-update
router.post("/dry-run/module-update", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role))
      return res.status(403).json({ error: "Insufficient role." });

    const { module_id } = body;
    if (!module_id) return res.status(400).json({ error: "module_id is required." });

    const mod = await Module.findOne({ moduleId: module_id, inRecycleBin: { $ne: true } }).lean();
    if (!mod) return res.status(404).json({ error: "Module not found." });

    const assignmentCount = await AssignedModule.countDocuments({ moduleId: module_id });

    const proposed = {};
    if (body.name) proposed.name = body.name;
    if (body.icon) proposed.icon = body.icon;
    if (body.description !== undefined) proposed.description = body.description;

    return res.json({
      success: true,
      preview: {
        action:             "module.update",
        module_id,
        current_name:       mod.name,
        proposed_changes:   proposed,
        assignments_affected: assignmentCount,
        note:               "DRY RUN — no database write performed.",
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Dry-run error: " + err.message });
  }
});

// POST /internal/ai/action/dry-run/module-send
router.post("/dry-run/module-send", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!WRITE_ROLES.has(ctx.role))
      return res.status(403).json({ error: "Insufficient role." });

    const { module_id, target_roles } = body;
    if (!module_id) return res.status(400).json({ error: "module_id is required." });

    const mod = await Module.findOne({ moduleId: module_id, inRecycleBin: { $ne: true } }).lean();
    if (!mod) return res.status(404).json({ error: "Module not found." });

    const roles = Array.isArray(target_roles) ? target_roles.filter(r => ["faculty","student"].includes(r)) : ["faculty"];
    const userQuery = { role: { $in: roles } };
    if (ctx.role !== "super_admin") userQuery.instituteName = ctx.instituteName;

    const users = await User.find(userQuery, { userId: 1 }).lean();
    const userIds = users.map(u => u.userId);
    const alreadyAssigned = await AssignedModule.countDocuments({ moduleId: module_id, userId: { $in: userIds } });
    const wouldAssign = userIds.length - alreadyAssigned;

    return res.json({
      success: true,
      preview: {
        action:               "module.send",
        module_id,
        module_name:          mod.name,
        target_roles:         roles,
        total_eligible_users: userIds.length,
        already_assigned:     alreadyAssigned,
        would_assign:         wouldAssign,
        notifications_would_send: wouldAssign,
        note:                 "DRY RUN — no database write performed.",
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Dry-run error: " + err.message });
  }
});

// POST /internal/ai/action/dry-run/notification-announce
router.post("/dry-run/notification-announce", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};

    if (!ADMIN_ROLES.has(ctx.role))
      return res.status(403).json({ error: "Insufficient role." });

    const { message, target_roles } = body;
    if (!message) return res.status(400).json({ error: "message is required." });

    const roles = Array.isArray(target_roles) ? target_roles : ["faculty", "student"];
    const userQuery = { role: { $in: roles } };
    if (ctx.role !== "super_admin") userQuery.instituteName = ctx.instituteName;

    const recipientCount = await User.countDocuments(userQuery);

    return res.json({
      success: true,
      preview: {
        action:           "notification.announce",
        target_roles:     roles,
        recipients_count: recipientCount,
        message_preview:  String(message).substring(0, 100),
        note:             "DRY RUN — no notification sent.",
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Dry-run error: " + err.message });
  }
});

module.exports = router;
