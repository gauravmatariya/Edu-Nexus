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
const { User } = require("../models/User");
const ActivityRecord = require("../models/ActivityRecord");
const AssignedModule = require("../models/AssignedModule");
const Notification = require("../models/Notification");
const ModuleTemplate = require("../models/ModuleTemplate");
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache                 = require("../config/cache");
const schemaEvolution       = require("../services/schemaEvolution");    // Phase 4
const moduleLifecycle       = require("../services/moduleLifecycle");     // Phase 4
const sseEmitter            = require("../services/sseEmitter");          // Phase 4
const { injectIntoTemplate } = require("../services/strictTemplateExport"); // Export fix
const mongoose              = require("mongoose");

const IS_DEV = process.env.NODE_ENV !== "production";
const VALID_FIELD_TYPES = new Set(["text", "number", "date", "time", "month", "url", "textarea", "select", "email", "file", "checklist", "year", "phone", "checkbox", "radio", "signature", "table", "section", "richtext"]);
const ROLE_ACCESS_VALUES = ["faculty", "student", "admin", "super_admin", "university_admin", "institute_admin"];

// Field projection for User queries in send routes — only fetch what's needed
const USER_SEND_FIELDS = { userId: 1, name: 1, username: 1, instituteName: 1, role: 1 };

function slugify(value, fallback = "module") {
  return String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/(^_|_$)/g, "")
    .substring(0, 64) || fallback;
}

async function uniqueModuleId(baseValue) {
  const base = slugify(baseValue);
  let moduleId = base;
  let counter = 1;
  while (await Module.exists({ moduleId })) {
    moduleId = `${base}_${counter}`;
    counter += 1;
  }
  return moduleId;
}

function normalizeFieldName(label, fallbackIndex) {
  return slugify(label, `field_${fallbackIndex + 1}`).substring(0, 40);
}

function normalizeFields(fields = []) {
  const seen = new Map();
  return fields
    .filter((field) => field && String(field.label || field.name || "").trim())
    .map((field, index) => {
      const label = String(field.label || field.name).trim();
      let name = String(field.name || "").trim();
      if (!name || /[^a-zA-Z0-9_]/.test(name)) name = normalizeFieldName(label, index);
      name = name.substring(0, 40) || `field_${index + 1}`;

      if (seen.has(name)) {
        const count = seen.get(name) + 1;
        seen.set(name, count);
        name = `${name}_${count}`;
      } else {
        seen.set(name, 1);
      }

      let type = String(field.type || "text").toLowerCase().trim().replace(/\s+/g, "_");
      const aliases = {
        dropdown: "select",
        long_text: "textarea",
        short_text: "text",
        file_upload: "file",
        rich_text: "richtext",
      };
      type = aliases[type] || type;
      if (!VALID_FIELD_TYPES.has(type)) type = "text";

      return {
        name,
        label,
        type,
        required: Boolean(field.required),
        options: Array.isArray(field.options)
          ? field.options.map((option) => String(option).trim()).filter(Boolean)
          : [],
      };
    });
}

function invalidateDataCaches() {
  cache.invalidatePrefix("modules_");
  cache.invalidatePrefix("records_");
  cache.invalidatePrefix("stats_");
  cache.invalidatePrefix("activityCounts_");
}

async function synchronizeModuleDependents(previousModule, updatedModule) {
  const setForAssignments = {
    moduleName: updatedModule.name,
    moduleIcon: updatedModule.icon || previousModule.icon,
    moduleFields: updatedModule.fields || [],
  };

  await AssignedModule.updateMany(
    { moduleId: updatedModule.moduleId },
    { $set: setForAssignments }
  );

  if (previousModule.name !== updatedModule.name) {
    await ActivityRecord.updateMany(
      { moduleName: previousModule.name },
      { $set: { moduleName: updatedModule.name, sheetSection: updatedModule.name } }
    );
    await Notification.updateMany(
      { moduleId: updatedModule.moduleId },
      { $set: { message: `Module updated: ${updatedModule.name}` } }
    );
  }
}

// ── GET default modules ──────────────────────────────────────────────────────
router.get("/default", authenticateToken, async (req, res) => {
  try {
    const modules = await cache.getOrSet("modules_default", 300, () =>
      Module.find({ isDefault: true }).sort({ createdAt: 1 }).lean()
    );
    res.json(modules);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch default modules" });
  }
});

// ── GET all modules (filtered by role) ─────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { role } = req.user;
    let query = {};

    let assignedModuleIds = [];
    if (role === "faculty") {
      const ActivityRecord = require("../models/ActivityRecord");
      const assignments = await ActivityRecord.find({ userUUID: req.user.userId }, { moduleId: 1 }).lean();
      assignedModuleIds = assignments.map(a => a.moduleId).filter(Boolean);
    }

    if (role === "institute_admin") {
      query.$or = [
        { isDefault: true },
        { instituteName: req.user.instituteName }
      ];
    } else if (role !== "super_admin" && role !== "admin" && role !== "university_admin") {
      // For faculty and student
      query.role_access = role;
      
      const orConditions = [{ isDefault: true }];
      if (req.user.instituteName) {
         orConditions.push({ instituteName: req.user.instituteName });
      }
      if (assignedModuleIds.length > 0) {
         orConditions.push({ moduleId: { $in: assignedModuleIds } });
      }
      query.$or = orConditions;
    }

    // Phase 4: Exclude Archived/Deprecated modules for non-admin users
    if (role !== "super_admin" && role !== "admin" && role !== "university_admin" && role !== "institute_admin") {
      query.lifecycleStatus = { $in: ["Active", null, undefined] };
    }
    query.inRecycleBin = { $ne: true };

    // Cache for 30 seconds to reduce Atlas round-trips on rapid tab switching.
    // Force-fresh with ?fresh=1 after mutations.
    const cacheKey = `modules_list_${role}_${req.user.instituteName || ""}_${req.user.userId}`;
    if (req.query.fresh) cache.del(cacheKey);
    const modules = await cache.getOrSet(cacheKey, 30, () =>
      Module.find(query, { templateMeta: 0 }).sort({ isDefault: -1, createdAt: 1 }).lean()
    );
    res.json(modules);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch modules" });
  }
});

// ── POST create custom module (super_admin, institute_admin only) ───────────────────────────
router.post("/", authenticateToken, authorizeRoles("super_admin", "institute_admin", "university_admin"), async (req, res) => {
  try {
    const { name, icon, fields, role_access, year, description, moduleColor, coverImage, theme } = req.body;
    if (!name || !fields || !fields.length) {
      return res.status(400).json({ error: "Module name and fields are required" });
    }

    const finalName = String(name).trim();
    const cleanFields = normalizeFields(fields);
    if (cleanFields.length === 0) {
      return res.status(400).json({ error: "At least one valid field is required" });
    }
    const moduleId = await uniqueModuleId(req.body.moduleId || finalName);

    const sheetSection = finalName;
    const instituteName = req.user.role === "institute_admin" ? req.user.instituteName : req.body.instituteName || "";

    // Use the MongoDB _id embedded in the JWT — avoids a User.findOne lookup
    // and guarantees createdBy is always a valid ObjectId (not a UUID string).
    const mongoose = require("mongoose");
    let createdById;
    if (req.user._id && mongoose.Types.ObjectId.isValid(req.user._id)) {
      createdById = new mongoose.Types.ObjectId(req.user._id);
    } else {
      // Fallback: look up by userId if the JWT predates the _id-in-JWT change
      if (IS_DEV) {
        console.log("--- DEBUG: create module ---");
        console.log("Incoming token user (Decoded user):", req.user);
        console.log("User lookup query:", { userId: req.user.userId });
      }
      
      const orConditions = [{ userId: req.user.userId }];
      if (mongoose.Types.ObjectId.isValid(req.user.userId)) {
        orConditions.push({ _id: req.user.userId });
      }
      const userDoc = await User.findOne({ $or: orConditions }, { _id: 1 }).lean();
      
      if (IS_DEV) console.log("Database response:", userDoc);
      if (!userDoc) {
        if (IS_DEV) console.log("Final API response: 404 User not found.");
        return res.status(404).json({ error: "User not found. Please log in again." });
      }
      createdById = userDoc._id;
    }

    const mod = await Module.create({
      moduleId,
      name: finalName,
      icon: icon || "📋",
      sheetSection,
      fields: cleanFields,
      isDefault: false,
      createdBy: createdById,
      instituteName,
      year: year || new Date().getFullYear(),
      description: description || "",
      moduleColor: moduleColor || "",
      coverImage: coverImage || "",
      theme: theme || "default",
      role_access: Array.isArray(role_access) && role_access.length > 0
        ? role_access
        : ["faculty", "student"],
      hasTemplate: !!req.body.templateId,
      templateVersion: req.body.templateId ? 1 : 0,
    });

    // If templateId was provided (Phase 3), link it
    if (req.body.templateId) {
      const ModuleTemplate = require("../models/ModuleTemplate");
      try {
        const template = await ModuleTemplate.findById(req.body.templateId);
        if (template) {
          if (template.moduleId.startsWith("temp_")) {
            // First module using this template, just update the ID
            template.moduleId = mod.moduleId;
            await template.save();
          } else {
            // Template already linked to another module (bundle scenario), duplicate it
            await ModuleTemplate.create({
              moduleId: mod.moduleId,
              originalFileName: template.originalFileName,
              originalMimeType: template.originalMimeType,
              originalFileData: template.originalFileData,
              fileSize: template.fileSize,
              extractedStructure: template.extractedStructure,
              version: 1,
            });
          }
        }
      } catch (tmplErr) {
        console.error("Failed to link template to module:", tmplErr.message);
      }
    }

    // Send notifications to all faculty in that institute if instituteName is set
    if (instituteName) {
      const Notification = require("../models/Notification");
      const faculties = await User.find({ role: "faculty", instituteName }, { userId: 1 }).lean();
      const notifications = faculties.map(faculty => ({
        userId: faculty.userId,
        message: `New module form has been assigned. Please fill it. Module: ${finalName}`,
        moduleId: mod.moduleId
      }));
      if (notifications.length > 0) {
        await Notification.insertMany(notifications);
      }
    }

    invalidateDataCaches();
    res.status(201).json(mod);
  } catch (err) {
    res.status(500).json({ error: "Failed to create module: " + err.message });
  }
});

// ── POST assign/send ALL modules to institute users ──────────────────────────
router.post("/send-all", authenticateToken, authorizeRoles("super_admin", "institute_admin", "university_admin"), async (req, res) => {
  try {
    const AssignedModule = require("../models/AssignedModule");
    const Notification   = require("../models/Notification");

    // Scope modules: institute_admin only sees their institute modules + defaults
    const modulesQuery = { inRecycleBin: { $ne: true } };
    if (req.user.role === "institute_admin") {
      modulesQuery.$or = [{ isDefault: true }, { instituteName: req.user.instituteName }];
    }
    const modules = await Module.find(modulesQuery).lean();
    if (modules.length === 0) {
      return res.status(404).json({ error: "No modules found to send." });
    }

    // Scope target users
    const userQuery = { role: { $in: ["faculty", "student"] } };
    if (req.user.role === "institute_admin") {
      userQuery.instituteName = req.user.instituteName;
    } else if (req.user.role === "university_admin" && req.user.instituteName && req.user.instituteName !== "ALL") {
      userQuery.instituteName = req.user.instituteName;
    }

    const targetUsers = await User.find(userQuery, USER_SEND_FIELDS).lean();
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: "No users found in your institute." });
    }

    // Get admin name
    const adminUser = await User.findOne({ userId: req.user.userId }, { name: 1 }).lean();
    const adminName = adminUser?.name || "Administrator";

    let totalInserted = 0;
    let totalSkipped  = 0;

    // ── Track per-user new-assignment counts to send ONE notification per user ──
    // Map: userId → { instituteName, newCount }
    const userNotifyMap = new Map();

    // Process each module × user combination
    for (const mod of modules) {
      // Determine which roles this module targets
      const targetRoles = mod.role_access && mod.role_access.length > 0
        ? mod.role_access.filter(r => ["faculty", "student"].includes(r))
        : ["faculty"];

      const eligibleUsers = targetUsers.filter(u => targetRoles.includes(u.role));
      if (eligibleUsers.length === 0) continue;

      // ── Bulk-query existing assignments for this module (eliminates N+1) ──
      const eligibleUserIds = eligibleUsers.filter(u => u.userId).map(u => u.userId);
      const existingAssignments = await AssignedModule.find(
        { moduleId: mod.moduleId, userId: { $in: eligibleUserIds } },
        { userId: 1 }
      ).lean();
      const alreadyAssignedSet = new Set(existingAssignments.map(a => a.userId));

      const assignmentsToInsert = [];
      const correspondingUsers  = [];

      for (const user of eligibleUsers) {
        // Skip if userId is missing (corrupted user record)
        if (!user.userId) {
          console.warn(`Skipping user without userId: ${user.name || user._id}`);
          continue;
        }
        // Skip if already assigned (O(1) Set lookup instead of DB query)
        if (alreadyAssignedSet.has(user.userId)) { totalSkipped++; continue; }

        assignmentsToInsert.push({
          moduleId:       mod.moduleId,
          moduleName:     mod.name,
          moduleIcon:     mod.icon || "📋",
          moduleFields:   mod.fields || [],
          userId:         user.userId,
          userName:       user.name || user.username || "",
          instituteName:  user.instituteName || req.user.instituteName || "",
          assignedBy:     req.user.userId,
          assignedByName: adminName,
          status:         "pending",
          formData:       {},
        });
        correspondingUsers.push(user);
      }

      if (assignmentsToInsert.length > 0) {
        await AssignedModule.insertMany(assignmentsToInsert);
        totalInserted += assignmentsToInsert.length;

        // Accumulate per-user new-module count — do NOT create notifications here.
        // A single consolidated notification is created per user after all modules
        // are processed, so the user receives exactly ONE notification regardless
        // of how many individual forms are included.
        for (const user of correspondingUsers) {
          if (!userNotifyMap.has(user.userId)) {
            userNotifyMap.set(user.userId, {
              instituteName: user.instituteName || req.user.instituteName || "",
              newCount: 0,
            });
          }
          userNotifyMap.get(user.userId).newCount += 1;
        }
      }
    }

    // ── Create exactly ONE notification per user summarising all new assignments ──
    if (userNotifyMap.size > 0) {
      const notificationsToInsert = [];
      for (const [userId, { instituteName, newCount }] of userNotifyMap.entries()) {
        notificationsToInsert.push({
          userId,
          instituteName,
          type:         "module_assigned",
          title:        "New Modules Assigned",
          message:      `You have been assigned ${newCount} new module form${newCount !== 1 ? "s" : ""} by your institute administrator. Please open My Modules to complete and submit them.`,
          moduleId:     "",
          assignmentId: "",
          batchId:      "",
          batchName:    "",
          read:         false,
        });
      }
      await Notification.insertMany(notificationsToInsert);
    }

    res.json({
      success: true,
      message: `All modules sent successfully. ${totalInserted} new assignments created${totalSkipped > 0 ? `, ${totalSkipped} already assigned (skipped)` : ""}.`,
      assigned: totalInserted,
      skipped: totalSkipped,
    });
  } catch (err) {
    console.error("Send-all error:", err);
    res.status(500).json({ error: "Failed to send modules: " + err.message });
  }
});


// ── POST send a BATCH of modules as one named bundle ────────────────────────
// Creates one AssignedModule per (user × module) all sharing batchId+batchName.
// Creates ONE notification per user (not one per form).
//
// Body: { batchName: "Annual Academic Data 2026", moduleIds: [...], targetRoles: [...] }
router.post("/send-batch", authenticateToken, authorizeRoles("super_admin", "institute_admin", "university_admin", "admin"), async (req, res) => {
  try {
    const {
      batchName,
      moduleIds,
      targetRoles,
      // Faculty custom targeting
      facultyTarget,      // "all" | "custom"
      targetDepartments,  // string[] — departments to include (custom)
      targetUserIds: customUserIds, // string[] — specific userIds (custom)
    } = req.body;

    if (!batchName || !batchName.trim()) {
      return res.status(400).json({ error: "Module Name (batchName) is required." });
    }
    if (!Array.isArray(moduleIds) || moduleIds.length === 0) {
      return res.status(400).json({ error: "moduleIds must be a non-empty array." });
    }

    const AssignedModule = require("../models/AssignedModule");
    const Notification   = require("../models/Notification");
    const crypto         = require("crypto");

    // Load the modules
    const mods = await Module.find({ moduleId: { $in: moduleIds } }).lean();
    if (mods.length === 0) {
      return res.status(404).json({ error: "No matching modules found." });
    }

    // Determine target roles
    const roles = Array.isArray(targetRoles) && targetRoles.length > 0
      ? targetRoles.filter(r => ["faculty", "student"].includes(r))
      : ["faculty"];

    // ── Institute scope ──────────────────────────────────────────────────────
    const instScope = req.user.role !== "super_admin"
      ? req.user.instituteName
      : (req.body.instituteName || null);

    if (req.user.role !== "super_admin" && !instScope) {
      return res.status(400).json({ error: "Admin has no institute name set." });
    }

    // ── Build target user list ───────────────────────────────────────────────
    // Faculty and students are fetched separately because faculty may use
    // custom targeting (department / individual) while students always get "all".
    let targetUsers = [];

    // ── Students: always all students in institute ───────────────────────────
    if (roles.includes("student")) {
      const studentQuery = { role: "student" };
      if (instScope) studentQuery.instituteName = instScope;
      const students = await User.find(studentQuery, USER_SEND_FIELDS).lean();
      targetUsers = targetUsers.concat(students);
    }

    // ── Faculty: all OR custom (dept / individual) ───────────────────────────
    if (roles.includes("faculty")) {
      const isCustom = facultyTarget === "custom";

      if (isCustom) {
        // Custom: build faculty query using departments and/or explicit userIds
        const orClauses = [];

        // Department filter
        if (Array.isArray(targetDepartments) && targetDepartments.length > 0) {
          const deptQuery = { role: "faculty", department: { $in: targetDepartments } };
          if (instScope) deptQuery.instituteName = instScope;
          orClauses.push(deptQuery);
        }

        // Explicit userId filter
        if (Array.isArray(customUserIds) && customUserIds.length > 0) {
          const uidQuery = { role: "faculty", userId: { $in: customUserIds } };
          if (instScope) uidQuery.instituteName = instScope;
          orClauses.push(uidQuery);
        }

        if (orClauses.length === 0) {
          return res.status(400).json({ error: "Custom faculty targeting requires at least one department or user selection." });
        }

        // Union of matching faculty (deduplicate by userId)
        const facultyResults = await User.find({ $or: orClauses }, USER_SEND_FIELDS).lean();
        const seenIds = new Set();
        for (const u of facultyResults) {
          if (u.userId && !seenIds.has(u.userId)) {
            seenIds.add(u.userId);
            targetUsers.push(u);
          }
        }
      } else {
        // "all" — send to every faculty in the institute
        const facultyQuery = { role: "faculty" };
        if (instScope) facultyQuery.instituteName = instScope;
        const faculty = await User.find(facultyQuery, USER_SEND_FIELDS).lean();
        targetUsers = targetUsers.concat(faculty);
      }
    }

    if (targetUsers.length === 0) {
      return res.status(404).json({ error: "No users found for the selected targeting options." });
    }

    // Find admin name
    const adminUser = await User.findOne({ userId: req.user.userId }, { name: 1 }).lean();
    const adminName = adminUser?.name || "Administrator";

    // Generate a unique batchId for this send operation
    const batchId = crypto.randomUUID();
    const trimmedBatchName = batchName.trim();

    let totalInserted = 0;
    let totalSkipped  = 0;

    // ── Bulk-query ALL existing assignments for these modules (eliminates N+1) ──
    const moduleIdList = mods.map(m => m.moduleId);
    const allTargetUserIds = targetUsers.filter(u => u.userId).map(u => u.userId);
    const existingAssignments = await AssignedModule.find(
      { moduleId: { $in: moduleIdList }, userId: { $in: allTargetUserIds } },
      { moduleId: 1, userId: 1 }
    ).lean();
    const alreadyAssignedSet = new Set(
      existingAssignments.map(a => `${a.moduleId}::${a.userId}`)
    );

    // For each user, build assignments then batch insert
    const allAssignments = [];
    const usersToNotify = [];

    for (const user of targetUsers) {
      if (!user.userId) continue;

      const userAssignments = [];

      for (const mod of mods) {
        if (alreadyAssignedSet.has(`${mod.moduleId}::${user.userId}`)) { totalSkipped++; continue; }

        userAssignments.push({
          moduleId:       mod.moduleId,
          moduleName:     mod.name,
          moduleIcon:     mod.icon || "📋",
          moduleFields:   mod.fields || [],
          batchId,
          batchName:      trimmedBatchName,
          userId:         user.userId,
          userName:       user.name || user.username || "",
          instituteName:  user.instituteName || instScope || "",
          assignedBy:     req.user.userId,
          assignedByName: adminName,
          status:         "pending",
          formData:       {},
        });
      }

      if (userAssignments.length > 0) {
        allAssignments.push(...userAssignments);
        usersToNotify.push(user);
      }
    }

    if (allAssignments.length > 0) {
      await AssignedModule.insertMany(allAssignments);
      totalInserted = allAssignments.length;

      const notificationsToInsert = usersToNotify.map(user => ({
        userId:        user.userId,
        instituteName: user.instituteName || instScope || "",
        type:          "module_assigned",
        title:         "New Module Assigned",
        message:       `You have received a new module from your institute: "${trimmedBatchName}". Please complete and submit all required forms.`,
        moduleId:      "",
        assignmentId:  "",
        batchId,
        batchName:     trimmedBatchName,
        read:          false,
      }));
      await Notification.insertMany(notificationsToInsert);
    }

    res.json({
      success: true,
      message: `Module "${trimmedBatchName}" sent successfully. ${totalInserted} form assignment(s) created${totalSkipped > 0 ? `, ${totalSkipped} already assigned (skipped)` : ""}.`,
      assigned: totalInserted,
      skipped:  totalSkipped,
      batchId,
      batchName: trimmedBatchName,
    });
  } catch (err) {
    console.error("Send-batch error:", err);
    res.status(500).json({ error: "Failed to send module batch: " + err.message });
  }
});


// ── POST send a SPECIFIC module to institute users ───────────────────────────
router.post("/:moduleId/send", authenticateToken, authorizeRoles("super_admin", "institute_admin", "university_admin", "admin"), async (req, res) => {
  try {
    const { moduleId } = req.params;
    const { targetRoles } = req.body; // array: ["faculty","student"] or subset

    const mod = await Module.findOne({ moduleId });
    if (!mod) return res.status(404).json({ error: "Module not found." });

    // Determine target roles: use provided or fall back to module's role_access
    const roles = Array.isArray(targetRoles) && targetRoles.length > 0
      ? targetRoles
      : (mod.role_access || ["faculty"]);

    // Build user query — always scoped to same institute
    const userQuery = { role: { $in: roles } };
    if (req.user.role !== "super_admin") {
      if (!req.user.instituteName) {
        return res.status(400).json({ error: "Admin has no institute name set." });
      }
      userQuery.instituteName = req.user.instituteName;
    } else if (req.body.instituteName) {
      userQuery.instituteName = req.body.instituteName;
    }

    const targetUsers = await User.find(userQuery, USER_SEND_FIELDS).lean();
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: "No users found in your institute for the selected roles." });
    }

    const AssignedModule = require("../models/AssignedModule");
    const Notification   = require("../models/Notification");

    // Find admin name
    const adminUser = await User.findOne({ userId: req.user.userId }, { name: 1 }).lean();
    const adminName = adminUser?.name || "Administrator";

    // ── Bulk-query existing assignments for this module (eliminates N+1) ──
    const targetUserIds = targetUsers.filter(u => u.userId).map(u => u.userId);
    const existingAssignments = await AssignedModule.find(
      { moduleId: mod.moduleId, userId: { $in: targetUserIds } },
      { userId: 1 }
    ).lean();
    const alreadyAssignedSet = new Set(existingAssignments.map(a => a.userId));

    const assignmentsToInsert = [];
    // Track which users get new assignments (for notification building after insert)
    const usersToNotify = [];

    for (const user of targetUsers) {
      if (!user.userId) continue;
      // Skip if already assigned (O(1) Set lookup)
      if (alreadyAssignedSet.has(user.userId)) continue;

      assignmentsToInsert.push({
        moduleId:      mod.moduleId,
        moduleName:    mod.name,
        moduleIcon:    mod.icon || "📋",
        moduleFields:  mod.fields || [],
        userId:        user.userId,
        userName:      user.name || user.username || "",
        instituteName: user.instituteName || req.user.instituteName || "",
        assignedBy:    req.user.userId,
        assignedByName: adminName,
        status:        "pending",
        formData:      {},
      });

      // Store user info parallel to assignmentsToInsert (same index)
      usersToNotify.push({
        userId:        user.userId,
        instituteName: user.instituteName || req.user.instituteName || "",
      });
    }

    let inserted = 0;
    if (assignmentsToInsert.length > 0) {
      const result = await AssignedModule.insertMany(assignmentsToInsert);
      inserted = result.length;

      // Build notifications NOW with correct assignmentId from inserted docs
      const notificationsToInsert = result.map((savedAssignment, i) => ({
        userId:        usersToNotify[i].userId,
        instituteName: usersToNotify[i].instituteName,
        type:          "module_assigned",
        title:         "New Module Assigned",
        message:       `You have received a new module from your institute: "${mod.name}". Please complete and submit the required forms.`,
        moduleId:      mod.moduleId,
        assignmentId:  savedAssignment._id.toString(),
        read:          false,
      }));

      if (notificationsToInsert.length > 0) {
        await Notification.insertMany(notificationsToInsert);
      }
    }

    const skipped = targetUsers.length - inserted;
    res.json({
      success: true,
      message: `Module "${mod.name}" sent to ${inserted} user(s). ${skipped > 0 ? `${skipped} already had it assigned.` : ""}`,
      assigned: inserted,
      skipped,
    });
  } catch (err) {
    console.error("Send module error:", err);
    res.status(500).json({ error: "Failed to send module: " + err.message });
  }
});

// ── POST reset/clear ALL module assignments ─────────────────────────────────────
router.post("/reset-all", authenticateToken, authorizeRoles("super_admin", "institute_admin", "university_admin"), async (req, res) => {
  try {
    const ActivityRecord = require("../models/ActivityRecord");
    const AssignedModule = require("../models/AssignedModule");
    const Notification   = require("../models/Notification");

    // Determine scope based on admin role
    let activityQuery   = {};
    let assignmentQuery = {};
    let notifQuery      = {};

    if (req.user.role === "institute_admin") {
      activityQuery.instituteId    = req.user.instituteName;
      assignmentQuery.instituteName = req.user.instituteName;
      notifQuery.instituteName      = req.user.instituteName;
    } else if (req.user.role === "university_admin" && req.user.instituteName && req.user.instituteName !== "ALL") {
      assignmentQuery.instituteName = req.user.instituteName;
      notifQuery.instituteName      = req.user.instituteName;
    }

    // Delete legacy ActivityRecord assignments
    const activityResult   = await ActivityRecord.deleteMany(activityQuery);
    // Delete new AssignedModule records
    const assignmentResult = await AssignedModule.deleteMany(assignmentQuery);
    // Delete module_assigned notifications in scope
    const notifResult      = await Notification.deleteMany({ ...notifQuery, type: "module_assigned" });
    // Delete legacy bulk notifications
    await Notification.deleteMany({ ...notifQuery, moduleId: "bulk" });

    const total = activityResult.deletedCount + assignmentResult.deletedCount;
    res.json({
      success: true,
      message: `Successfully reset assigned modules (${total} assignment records and ${notifResult.deletedCount} notifications removed).`
    });
  } catch (err) {
    console.error("Error resetting modules:", err);
    res.status(500).json({ error: "Failed to reset modules." });
  }
});



// ── POST duplicate a module ───────────────────────────────────────────────────
router.post("/:id/duplicate", authenticateToken, authorizeRoles("super_admin", "institute_admin"), async (req, res) => {
  try {
    const originalMod = await Module.findById(req.params.id);
    if (!originalMod) return res.status(404).json({ error: "Module not found" });

    // institute_admin can only duplicate modules that belong to their own institute or default modules (to make custom copies)
    if (req.user.role === "institute_admin" && !originalMod.isDefault && originalMod.instituteName !== req.user.instituteName) {
      return res.status(403).json({ error: "You can only duplicate modules belonging to your institute." });
    }

    const newName = originalMod.name + " (Copy)";
    const newModuleId = newName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "") + "_" + Date.now().toString().slice(-4);
    
    // Copy the module
    const duplicatedMod = await Module.create({
      moduleId: newModuleId,
      name: newName,
      icon: originalMod.icon,
      sheetSection: newName,
      fields: normalizeFields(originalMod.fields || []),
      isDefault: false,
      createdBy: req.user._id || originalMod.createdBy,
      instituteName: req.user.role === "institute_admin" ? req.user.instituteName : originalMod.instituteName,
      year: originalMod.year,
      role_access: originalMod.role_access,
      description: originalMod.description,
      moduleColor: originalMod.moduleColor,
      coverImage: originalMod.coverImage,
      theme: originalMod.theme,
      hasTemplate: originalMod.hasTemplate,
      templateVersion: originalMod.templateVersion,
    });

    // If it has a template, duplicate the template memory too
    if (originalMod.hasTemplate) {
      const ModuleTemplate = require("../models/ModuleTemplate");
      const existingTemplate = await ModuleTemplate.findOne({ moduleId: originalMod.moduleId });
      if (existingTemplate) {
        await ModuleTemplate.create({
          moduleId: duplicatedMod.moduleId,
          originalFileName: existingTemplate.originalFileName,
          originalMimeType: existingTemplate.originalMimeType,
          originalFileData: existingTemplate.originalFileData,
          fileSize: existingTemplate.fileSize,
          extractedStructure: existingTemplate.extractedStructure,
          formattingRules: existingTemplate.formattingRules,
          exportTemplate: existingTemplate.exportTemplate,
          mappingRules: existingTemplate.mappingRules,
          version: existingTemplate.version,
        });
      }
    }

    invalidateDataCaches();
    res.status(201).json(duplicatedMod);
  } catch (err) {
    console.error("Duplicate module error:", err);
    res.status(500).json({ error: "Failed to duplicate module: " + err.message });
  }
});

// ── PUT update custom module (super_admin or institute_admin for own modules) ──
router.put("/:id", authenticateToken, authorizeRoles("super_admin", "institute_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id);
    if (!mod) return res.status(404).json({ error: "Module not found" });
    if (mod.isDefault) return res.status(403).json({ error: "Cannot edit default modules" });

    // institute_admin can only edit modules that belong to their own institute
    if (req.user.role === "institute_admin" && mod.instituteName !== req.user.instituteName) {
      return res.status(403).json({ error: "You can only edit modules belonging to your institute." });
    }

    // Store previous fields for schema evolution diff
    const previousFields = previousModule.fields || [];

    if (name) {
      mod.name = String(name).trim();
      mod.sheetSection = mod.name;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "icon")) mod.icon = icon || mod.icon;
    if (fields) {
      const cleanFields = normalizeFields(fields);
      if (cleanFields.length === 0) {
        return res.status(400).json({ error: "At least one valid field is required" });
      }
      mod.fields = cleanFields;
    }
    if (Array.isArray(role_access)) {
      const invalid = role_access.filter((role) => !ROLE_ACCESS_VALUES.includes(role));
      if (invalid.length > 0) {
        return res.status(400).json({ error: `Invalid roles: ${invalid.join(", ")}` });
      }
      mod.role_access = role_access;
    }
    if (Object.prototype.hasOwnProperty.call(req.body, "description")) mod.description = description || "";
    if (Object.prototype.hasOwnProperty.call(req.body, "moduleColor")) mod.moduleColor = moduleColor || "";
    if (Object.prototype.hasOwnProperty.call(req.body, "coverImage")) mod.coverImage = coverImage || "";
    if (Object.prototype.hasOwnProperty.call(req.body, "theme")) mod.theme = theme || "default";
    if (Object.prototype.hasOwnProperty.call(req.body, "bundleId")) mod.bundleId = bundleId || "";
    await mod.save();
    await synchronizeModuleDependents(previousModule, mod.toObject());

    // Phase 4: Trigger schema evolution migration (non-blocking)
    if (fields) {
      const diff = schemaEvolution.computeDiff(previousFields, mod.fields);
      setImmediate(() => {
        schemaEvolution.migrate(
          mod.moduleId,
          mod.instituteName || "",
          diff,
          { userId: req.user.userId, username: req.user.username }
        ).catch(e => console.error("[schemaEvolution] migration error:", e.message));
      });
    }

    // SSE broadcast (non-blocking)
    setImmediate(() => {
      sseEmitter.emit("module_updated", {
        entityId:     mod.moduleId,
        entityType:   "Module",
        moduleName:   mod.name,
        instituteName: mod.instituteName || "",
        changedBy:    req.user.username || req.user.userId,
        timestamp:    new Date().toISOString(),
      });
    });

    invalidateDataCaches();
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

    const validRoles = ROLE_ACCESS_VALUES;
    const invalid = role_access.filter(r => !validRoles.includes(r));
    if (invalid.length > 0) {
      return res.status(400).json({ error: `Invalid roles: ${invalid.join(", ")}` });
    }

    mod.role_access = role_access;
    await mod.save();
    invalidateDataCaches();
    res.json(mod);
  } catch (err) {
    res.status(500).json({ error: "Failed to update role access" });
  }
});

// ── DELETE custom module (super_admin or institute_admin for own modules) ────
router.delete("/:id", authenticateToken, authorizeRoles("super_admin", "institute_admin"), async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const mod = await Module.findById(req.params.id).session(session);
    if (!mod) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: "Module not found" });
    }
    if (mod.isDefault) {
      await session.abortTransaction();
      session.endSession();
      return res.status(403).json({ error: "Cannot delete default modules" });
    }

    // institute_admin can only delete modules that belong to their own institute
    if (req.user.role === "institute_admin" && mod.instituteName !== req.user.instituteName) {
      await session.abortTransaction();
      session.endSession();
      return res.status(403).json({ error: "You can only delete modules belonging to your institute." });
    }

    const parentBundleId = mod.bundleId || null;

    // We will soft delete the module and its dependents.
    const CollectionBin = require("../models/CollectionBin");
    const ActivityRecord = require("../models/ActivityRecord");
    const ModuleTemplate = require("../models/ModuleTemplate");
    const AssignedModule = require("../models/AssignedModule");
    const Notification = require("../models/Notification");

    const instName = mod.instituteName || req.user.instituteName || "";

    // ── Smart bin grouping: reuse the most-recent "Deleted Forms" bin entry
    //    for this institute if it was created today. This keeps the Recycle Bin
    //    clean instead of creating a new entry for every deleted form.
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    let binEntry = await CollectionBin.findOne({
      instituteName: instName,
      status:        "SOFT_DELETED",
      deleteReason:  "Single module deletion",
      deletedAt:     { $gte: todayStart },
    }).session(session);

    const recordsCount    = await ActivityRecord.countDocuments({ moduleId: mod.moduleId }).session(session);
    const templatesCount  = await ModuleTemplate.countDocuments({ moduleId: mod.moduleId }).session(session);
    const assignmentsCount= await AssignedModule.countDocuments({ moduleId: mod.moduleId }).session(session);

    if (binEntry) {
      // Reuse existing daily "Deleted Forms" group entry
      binEntry.moduleIds    = [...new Set([...(binEntry.moduleIds || []), mod.moduleId])];
      binEntry.moduleCount  = (binEntry.moduleCount || 0) + 1;
      binEntry.recordCount  = (binEntry.recordCount  || 0) + recordsCount;
      binEntry.name         = `🗑️ Deleted Forms (${new Date().toLocaleDateString("en-GB", { day:"2-digit", month:"short" })})`;
      if (mod.sourceDocumentId) {
        binEntry.sourceDocumentIds = [...new Set([...(binEntry.sourceDocumentIds || []), mod.sourceDocumentId])];
      }
      await binEntry.save({ session });
    } else {
      // Create a new grouped bin entry for today
      const [newEntry] = await CollectionBin.create(
        [{
          originalBundleId:  parentBundleId || `ORPHAN_${mod.moduleId}`,
          immutableCollId:   mod.immutableCollId || null,
          name:              `🗑️ Deleted Forms (${new Date().toLocaleDateString("en-GB", { day:"2-digit", month:"short" })})`,
          icon:              "🗑️",
          subtitle:          "Individual form deletions grouped for the day",
          instituteName:     instName,
          moduleCount:       1,
          recordCount:       recordsCount,
          templateCount:     templatesCount,
          assignmentCount:   assignmentsCount,
          moduleIds:         [mod.moduleId],
          sourceDocumentIds: mod.sourceDocumentId ? [mod.sourceDocumentId] : [],
          deletedAt:         new Date(),
          deletedBy:         req.user.userId || "",
          deleteReason:      "Single module deletion",
          // Auto-purge eligibility: 15 days from deletion
          expiresAt:         new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
          status:            "SOFT_DELETED",
        }],
        { session }
      );
      binEntry = newEntry;
    }

    const binId = binEntry.binId;
    const softDeleteUpdate = { inRecycleBin: true, binId: binId };

    // Soft delete the module itself
    await Module.findByIdAndUpdate(req.params.id, softDeleteUpdate).session(session);

    // Soft delete module dependents
    await ActivityRecord.updateMany({ moduleId: mod.moduleId }, softDeleteUpdate).session(session);
    await ModuleTemplate.updateMany({ moduleId: mod.moduleId }, softDeleteUpdate).session(session);
    await AssignedModule.updateMany({ moduleId: mod.moduleId }, softDeleteUpdate).session(session);
    
    // Notifications don't have recycle bin support, so we hard delete them
    await Notification.deleteMany({ moduleId: mod.moduleId }).session(session);

    // Remove from parent SourceDocument.linkedModules
    if (mod.sourceDocumentId) {
      const SourceDocument = require("../models/SourceDocument");
      await SourceDocument.updateOne(
        { documentId: mod.sourceDocumentId },
        { $pull: { linkedModules: mod.moduleId } }
      ).session(session);
    }

    // If this was the last module in its bundle, move the bundle to Recycle Bin as well
    if (parentBundleId && mongoose.Types.ObjectId.isValid(parentBundleId)) {
      const remaining = await Module.countDocuments({ bundleId: parentBundleId, inRecycleBin: { $ne: true } }).session(session);
      if (remaining === 0) {
        const Bundle = require("../models/Bundle");
        const bundle = await Bundle.findById(parentBundleId).session(session);
        if (bundle) {
          await CollectionBin.create(
            [{
              originalBundleId:  parentBundleId,
              immutableCollId:   bundle.immutableCollId || null,
              name:              bundle.name,
              icon:              bundle.icon || "📁",
              subtitle:          bundle.subtitle || "",
              accentGrad:        bundle.accentGrad || "",
              accentColor:       bundle.accentColor || "",
              instituteName:     bundle.instituteName || req.user.instituteName || "",
              moduleSnapshots:   [],
              moduleIds:         [],
              sourceDocumentIds: [],
              deletedAt:         new Date(),
              deletedBy:         req.user.userId || "",
              deleteReason:      "Last module in collection deleted",
              status:            "SOFT_DELETED",
            }],
            { session }
          );
          
          const bundleSoftDelete = { inRecycleBin: true, binId: binEntry.binId };
          await Bundle.findByIdAndUpdate(parentBundleId, bundleSoftDelete).session(session);
        }
      }
    }

    await session.commitTransaction();
    invalidateDataCaches();
    res.json({ message: "Module deleted" });
  } catch (err) {
    await session.abortTransaction();
    res.status(500).json({ error: "Failed to delete module: " + err.message });
  } finally {
    session.endSession();
  }
});


// ── PUT /:id/lifecycle — Transition module lifecycle status (Phase 4) ────────
router.put("/:id/lifecycle", authenticateToken, authorizeRoles("institute_admin", "admin", "super_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id);
    if (!mod) return res.status(404).json({ error: "Module not found" });

    const { status, reason } = req.body;
    if (!status) return res.status(400).json({ error: "status is required" });

    await moduleLifecycle.transition({ module: mod, newStatus: status, actor: req.user, reason: reason || "" });

    invalidateDataCaches();
    res.json({ success: true, moduleId: mod.moduleId, lifecycleStatus: mod.lifecycleStatus });
  } catch (err) {
    if (err.code === "INVALID_MODULE_TRANSITION" || err.code === "MODULE_TRANSITION_FORBIDDEN") {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: "Failed to update lifecycle: " + err.message });
  }
});

// ── GET /:id/lifecycle-history — Retrieve lifecycle audit history (Phase 4) ──
router.get("/:id/lifecycle-history", authenticateToken, authorizeRoles("institute_admin", "admin", "super_admin"), async (req, res) => {
  try {
    const mod = await Module.findById(req.params.id, { lifecycleHistory: 1, lifecycleStatus: 1, name: 1 }).lean();
    if (!mod) return res.status(404).json({ error: "Module not found" });
    res.json({ success: true, lifecycleStatus: mod.lifecycleStatus, history: mod.lifecycleHistory || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /:moduleId/export-saved-template ──────────────────────────────────
//
// STRICT 1:1 TEMPLATE EXPORT — for modules with hasTemplate: true
// (i.e. imported via AI Manager and already have a stored ModuleTemplate).
//
// Logic:
//   1. Verify module exists and hasTemplate is true
//   2. Load ModuleTemplate.originalFileData (the raw .xlsx binary)
//   3. Fetch all ActivityRecords for this module scoped to the caller's institute
//   4. Call strictTemplateExport.injectIntoTemplate() — value-only injection,
//      zero style mutation guaranteed by xlsx-populate's XML-level write
//   5. Stream the resulting buffer as a .xlsx download
//
router.post(
  "/:moduleId/export-saved-template",
  authenticateToken,
  async (req, res) => {
    try {
      const { moduleId } = req.params;
      const { userId, instituteName, role } = req.user;

      // ── 1. Load module ──
      const mod = await Module.findOne({ moduleId }).lean();
      if (!mod) {
        return res.status(404).json({ error: "Module not found." });
      }
      if (!mod.hasTemplate) {
        return res.status(400).json({
          error:
            "This module does not have a saved template. Use the upload flow instead.",
        });
      }

      // ── 2. Load the stored template binary ──
      const template = await ModuleTemplate.findOne({ moduleId }).lean();
      if (!template || !template.originalFileData) {
        return res.status(404).json({
          error:
            "Template file not found in database. Please re-import the module via AI Manager.",
        });
      }

      const origName = template.originalFileName || `${mod.name}.xlsx`;
      const isXlsx =
        (template.originalMimeType || "").includes("spreadsheet") ||
        (template.originalMimeType || "").includes("excel") ||
        origName.match(/\.(xlsx|xls)$/i);

      if (!isXlsx) {
        return res.status(422).json({
          error:
            "Saved template is not an Excel file (.xlsx/.xls). Only Excel templates support strict formatting preservation.",
        });
      }

      // ── 3. Fetch records scoped to institute + module ──
      //     Admins see all institute records; faculty/students see their own.
      const ADMIN_ROLES = [
        "super_admin",
        "university_admin",
        "institute_admin",
        "admin",
      ];
      const recordQuery = {
        moduleId,
        inRecycleBin: { $ne: true },
        status: { $nin: ["Archived", "Deprecated", "Superseded"] },
      };
      if (ADMIN_ROLES.includes(role)) {
        if (instituteName) recordQuery.instituteId = instituteName;
      } else {
        recordQuery.userUUID = userId;
      }

      const ActivityRecord = require("../models/ActivityRecord");
      const records = await ActivityRecord.find(recordQuery)
        .sort({ createdAt: 1 })
        .lean();

      // ── 4. Inject data into template using xlsx-populate (value-only) ──
      const outputBuffer = await injectIntoTemplate(
        template.originalFileData,
        mod,
        records
      );

      // ── 5. Stream as download ──
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const safeModName = mod.name.replace(/[^a-zA-Z0-9\-_]/g, "_");
      const fileName = `${safeModName}_${dateStr}.xlsx`;

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${encodeURIComponent(fileName)}"`
      );
      res.setHeader("X-Record-Count", String(records.length));
      return res.send(outputBuffer);
    } catch (err) {
      console.error("[StrictTemplateExport] Route error:", err);
      return res.status(500).json({
        error: "Export failed.",
        details: err.message,
      });
    }
  }
);

module.exports = router;
