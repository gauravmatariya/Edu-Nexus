/**
 * routes/internalAI.js — Internal AI Tool Endpoints
 *
 * Step 4: Secure, internal-only routes called by the Python Tool Layer
 * (via NodeInternalClient) to access EduNexus data with existing business logic.
 *
 * Mount point:  /internal/ai
 *
 * Authentication:  x-internal-api-key header (shared secret, NOT a user JWT).
 *                  This router is NEVER exposed publicly.
 *
 * Authorization:   user_context in the request body carries { userId, role, instituteName, department }.
 *                  These are trusted values forwarded from the authenticated Node agent pipeline.
 *                  The Node agent already validated req.user via authenticateToken.
 *                  Institute scope is ALWAYS enforced server-side from user_context.instituteName.
 *                  The client cannot override institute by sending a different instituteName —
 *                  it is used only to NARROW results to the authorized scope.
 *
 * Data sanitization: All responses strip security-sensitive fields before returning.
 *
 * Pagination: page_size is capped at AI_TOOL_MAX_PAGE_SIZE (default 50).
 *
 * Endpoints:
 *   POST /internal/ai/user/current        — user.get_current
 *   POST /internal/ai/faculty/search      — faculty.search
 *   POST /internal/ai/module/list         — module.list
 *   POST /internal/ai/module/get          — module.get
 *   POST /internal/ai/submission/list     — submission.list
 *   POST /internal/ai/submission/status   — submission.status
 *   POST /internal/ai/academic-year/current — academic_year.get_current
 *   POST /internal/ai/institute/current   — institute.get_current
 */

"use strict";

const express    = require("express");
const router     = express.Router();
const mongoose   = require("mongoose");
const logger     = require("../utils/logger");

// ── Models ────────────────────────────────────────────────────────────────
const { User }         = require("../models/User");
const { Module }       = require("../models/Module");
const AssignedModule   = require("../models/AssignedModule");
const InstitutionConfig = require("../models/InstitutionConfig");

// ── Constants ─────────────────────────────────────────────────────────────
const MAX_PAGE_SIZE = parseInt(process.env.AI_TOOL_MAX_PAGE_SIZE, 10) || 50;

// ── Sensitive field lists (never returned to AI layer) ────────────────────
const USER_BLOCKED_FIELDS = new Set([
  "password", "passwordHistory", "passwordChangedAt",
  "failedLoginAttempts", "lockedUntil",
  "mfaEnabled", "mfaSecret", "mfaBackupCodes",
  "sessions", "google",
  "__v",
]);

// ── Internal API key authentication ──────────────────────────────────────
function validateInternalKey(req, res, next) {
  const provided = req.headers["x-internal-api-key"] || "";
  const expected = process.env.INTERNAL_AI_API_KEY || process.env.AI_ENGINE_API_KEY || "";

  if (!expected) {
    logger.warn("[internalAI] INTERNAL_AI_API_KEY not configured — rejecting all internal calls");
    return res.status(503).json({ error: "Internal AI service not configured." });
  }

  if (!provided || provided !== expected) {
    logger.warn("[internalAI] Invalid internal API key", { ip: req.ip, path: req.path });
    return res.status(401).json({ error: "Unauthorized internal access." });
  }

  next();
}

// ── Extract and validate user_context from body ───────────────────────────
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

// ── Sanitize a user document ──────────────────────────────────────────────
function sanitizeUser(doc) {
  if (!doc) return null;
  const out = {};
  for (const [k, v] of Object.entries(doc)) {
    if (!USER_BLOCKED_FIELDS.has(k)) {
      out[k] = v;
    }
  }
  // Convert _id to string
  if (out._id) out._id = String(out._id);
  return out;
}

// ── Sanitize a module document ────────────────────────────────────────────
function sanitizeModule(doc, { includeFields = false } = {}) {
  if (!doc) return null;
  return {
    moduleId:        doc.moduleId,
    name:            doc.name,
    icon:            doc.icon,
    description:     doc.description,
    category:        doc.category,
    sheetSection:    doc.sheetSection,
    lifecycleStatus: doc.lifecycleStatus,
    instituteName:   doc.instituteName,
    role_access:     doc.role_access,
    isDefault:       doc.isDefault,
    version:         doc.version,
    createdAt:       doc.createdAt,
    fields:          includeFields
      ? (doc.fields || []).map(f => ({
          name:     f.name,
          label:    f.label,
          type:     f.type,
          required: f.required,
          options:  f.options,
          // Include validation metadata for form.get use-case
          validationConfig: f.validationConfig || {},
          standardKey:      f.standardKey,
          semanticRole:     f.semanticRole,
        }))
      : undefined,
  };
}

// ── Sanitize an assigned module / submission ──────────────────────────────
function sanitizeSubmission(doc) {
  if (!doc) return null;
  return {
    _id:           String(doc._id || ""),
    moduleId:      doc.moduleId,
    moduleName:    doc.moduleName,
    batchId:       doc.batchId,
    batchName:     doc.batchName,
    userId:        doc.userId,
    userName:      doc.userName,
    status:        doc.status,
    submittedAt:   doc.submittedAt,
    createdAt:     doc.createdAt,
    updatedAt:     doc.updatedAt,
    instituteName: doc.instituteName,
    // formData returned only on explicit requests via submission.list (needed for analysis)
    // Do NOT include moduleFields snapshot (can be large, schema already in module.get)
  };
}

// ── Clamp and validate pagination ─────────────────────────────────────────
function getPagination(body) {
  const page      = Math.max(1, parseInt(body.page, 10)      || 1);
  const page_size = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(body.page_size, 10) || 20));
  return { page, page_size, skip: (page - 1) * page_size };
}

// ─────────────────────────────────────────────────────────────────────────
// Apply auth middleware to all routes in this router
// ─────────────────────────────────────────────────────────────────────────
router.use(validateInternalKey);

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/user/current
// Tool: user.get_current
// Returns non-sensitive identity info for the authenticated user.
// ─────────────────────────────────────────────────────────────────────────
router.post("/user/current", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const user = await User.findOne(
      { userId: ctx.userId },
      { name: 1, userId: 1, role: 1, instituteName: 1, department: 1, email: 1, username: 1, created_at: 1 }
    ).lean();

    if (!user) {
      return res.json({ success: true, user: null, message: "User not found" });
    }

    res.json({
      success: true,
      user: {
        user_id:       user.userId,
        display_name:  user.name || user.username,
        role:          user.role,
        institute_id:  user.instituteName,  // instituteName is the institute identifier
        department:    user.department,
        email:         user.email || null,
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] user/current error", { err: err.message });
    res.status(500).json({ error: "Failed to retrieve user context." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/faculty/search
// Tool: faculty.search
// Searches faculty within the authenticated user's institute.
// ─────────────────────────────────────────────────────────────────────────
router.post("/faculty/search", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};
    const { page, page_size, skip } = getPagination(body);

    // Institute scope: ALWAYS derived from user_context, never from input
    const query = {
      role:          "faculty",
      instituteName: ctx.instituteName,
    };

    // Optional filters from validated input
    if (body.department && typeof body.department === "string") {
      query.department = body.department.trim().substring(0, 100);
    }
    if (body.query && typeof body.query === "string") {
      const searchTerm = body.query.trim().substring(0, 100);
      if (searchTerm) {
        query.$or = [
          { name:     { $regex: searchTerm, $options: "i" } },
          { username: { $regex: searchTerm, $options: "i" } },
          { email:    { $regex: searchTerm, $options: "i" } },
        ];
      }
    }

    const [users, total] = await Promise.all([
      User.find(query, {
        userId: 1, name: 1, email: 1, department: 1,
        username: 1, instituteName: 1, role: 1, created_at: 1,
      })
        .skip(skip)
        .limit(page_size)
        .lean(),
      User.countDocuments(query),
    ]);

    res.json({
      success: true,
      results: users.map(u => ({
        user_id:       u.userId,
        display_name:  u.name || u.username,
        department:    u.department,
        email:         u.email || null,
        institute_id:  u.instituteName,
      })),
      total,
      page,
      page_size,
      has_more: skip + users.length < total,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] faculty/search error", { err: err.message });
    res.status(500).json({ error: "Failed to search faculty." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/module/list
// Tool: module.list
// Lists modules visible to the user per existing business rules.
// ─────────────────────────────────────────────────────────────────────────
router.post("/module/list", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};
    const { page, page_size, skip } = getPagination(body);

    const { role, instituteName } = ctx;

    // Replicate existing module visibility logic from routes/modules.js
    let query = { inRecycleBin: { $ne: true } };

    if (role === "institute_admin") {
      query.$or = [{ isDefault: true }, { instituteName }];
    } else if (role !== "super_admin" && role !== "admin" && role !== "university_admin") {
      // faculty / student
      query.role_access = role;
      query.$or = [{ isDefault: true }];
      if (instituteName) query.$or.push({ instituteName });
    }

    // Non-admin: hide Archived/Deprecated
    if (!["super_admin", "admin", "university_admin", "institute_admin"].includes(role)) {
      query.lifecycleStatus = { $in: ["Active", null] };
    }

    // Optional filter by status
    if (body.status && typeof body.status === "string") {
      query.lifecycleStatus = body.status.trim();
    }

    const [modules, total] = await Promise.all([
      Module.find(query, {
        moduleId: 1, name: 1, icon: 1, description: 1, category: 1,
        sheetSection: 1, lifecycleStatus: 1, instituteName: 1,
        role_access: 1, isDefault: 1, version: 1, createdAt: 1,
      })
        .sort({ isDefault: -1, createdAt: 1 })
        .skip(skip)
        .limit(page_size)
        .lean(),
      Module.countDocuments(query),
    ]);

    res.json({
      success: true,
      results: modules.map(m => sanitizeModule(m, { includeFields: false })),
      total,
      page,
      page_size,
      has_more: skip + modules.length < total,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] module/list error", { err: err.message });
    res.status(500).json({ error: "Failed to list modules." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/module/get
// Tool: module.get
// Returns a single module with full field definitions.
// ─────────────────────────────────────────────────────────────────────────
router.post("/module/get", async (req, res) => {
  try {
    const ctx     = extractUserContext(req.body);
    const body    = req.body.input || {};
    const { role, instituteName } = ctx;

    const moduleId = String(body.module_id || "").trim();
    if (!moduleId) {
      return res.status(400).json({ error: "module_id is required" });
    }

    // Build scope-aware query — never trust module_id alone
    const query = { moduleId, inRecycleBin: { $ne: true } };

    // Enforce institute scope for non-super-admin
    if (role !== "super_admin" && role !== "university_admin") {
      query.$or = [{ isDefault: true }, { instituteName }];
    }

    const mod = await Module.findOne(query).lean();

    if (!mod) {
      return res.json({ success: true, module: null, message: "Module not found or not authorized." });
    }

    res.json({
      success: true,
      module: sanitizeModule(mod, { includeFields: true }),
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] module/get error", { err: err.message });
    res.status(500).json({ error: "Failed to retrieve module." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/submission/list
// Tool: submission.list
// Lists AssignedModule submissions scoped to authorized user/institute.
// ─────────────────────────────────────────────────────────────────────────
router.post("/submission/list", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};
    const { page, page_size, skip } = getPagination(body);
    const { userId, role, instituteName } = ctx;

    const ADMIN_ROLES = new Set(["super_admin", "university_admin", "institute_admin", "admin"]);
    const isAdmin = ADMIN_ROLES.has(role);

    const query = { inRecycleBin: { $ne: true } };

    // Institute scope
    if (role !== "super_admin" && role !== "university_admin") {
      query.instituteName = instituteName;
    }

    // Non-admin: can only see own submissions
    if (!isAdmin) {
      query.userId = userId;
    } else {
      // Admin: optional filter by userId
      if (body.faculty_id && typeof body.faculty_id === "string") {
        query.userId = body.faculty_id.trim();
      }
    }

    // Optional filters
    if (body.module_id  && typeof body.module_id  === "string") query.moduleId = body.module_id.trim();
    if (body.status     && typeof body.status     === "string") query.status   = body.status.trim();

    const [submissions, total] = await Promise.all([
      AssignedModule.find(query, {
        _id: 1, moduleId: 1, moduleName: 1, batchId: 1, batchName: 1,
        userId: 1, userName: 1, status: 1, submittedAt: 1,
        instituteName: 1, createdAt: 1, updatedAt: 1,
      })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(page_size)
        .lean(),
      AssignedModule.countDocuments(query),
    ]);

    res.json({
      success: true,
      results: submissions.map(sanitizeSubmission),
      total,
      page,
      page_size,
      has_more: skip + submissions.length < total,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] submission/list error", { err: err.message });
    res.status(500).json({ error: "Failed to list submissions." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/submission/status
// Tool: submission.status
// Returns a completion summary (counts) for scoped submissions.
// ─────────────────────────────────────────────────────────────────────────
router.post("/submission/status", async (req, res) => {
  try {
    const ctx  = extractUserContext(req.body);
    const body = req.body.input || {};
    const { userId, role, instituteName } = ctx;

    const ADMIN_ROLES = new Set(["super_admin", "university_admin", "institute_admin", "admin"]);
    const isAdmin = ADMIN_ROLES.has(role);

    const query = { inRecycleBin: { $ne: true } };

    if (role !== "super_admin" && role !== "university_admin") {
      query.instituteName = instituteName;
    }
    if (!isAdmin) {
      query.userId = userId;
    } else if (body.faculty_id && typeof body.faculty_id === "string") {
      query.userId = body.faculty_id.trim();
    }
    if (body.module_id && typeof body.module_id === "string") {
      query.moduleId = body.module_id.trim();
    }

    // Aggregate status counts
    const [total, submitted, in_progress, pending] = await Promise.all([
      AssignedModule.countDocuments(query),
      AssignedModule.countDocuments({ ...query, status: "submitted" }),
      AssignedModule.countDocuments({ ...query, status: "in_progress" }),
      AssignedModule.countDocuments({ ...query, status: "pending" }),
    ]);

    const incomplete   = total - submitted;
    const completion_pct = total > 0 ? Math.round((submitted / total) * 100) : 0;

    res.json({
      success: true,
      status: {
        total,
        submitted,
        in_progress,
        pending,
        incomplete,
        completion_percentage: completion_pct,
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] submission/status error", { err: err.message });
    res.status(500).json({ error: "Failed to compute submission status." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/academic-year/current
// Tool: academic_year.get_current
// Returns the current academic year from InstitutionConfig.
// ─────────────────────────────────────────────────────────────────────────
router.post("/academic-year/current", async (req, res) => {
  try {
    const ctx = extractUserContext(req.body);

    const config = await InstitutionConfig.findOne(
      { institutionId: ctx.instituteName.toLowerCase() },
      { "academicCalendar.currentYear": 1, "academicCalendar.yearType": 1 }
    ).lean();

    const currentYear = config?.academicCalendar?.currentYear || null;
    const yearType    = config?.academicCalendar?.yearType    || null;

    res.json({
      success: true,
      academic_year: {
        current_year: currentYear,
        year_type:    yearType,
        institute_id: ctx.instituteName,
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] academic-year/current error", { err: err.message });
    res.status(500).json({ error: "Failed to retrieve academic year." });
  }
});

// ─────────────────────────────────────────────────────────────────────────
// POST /internal/ai/institute/current
// Tool: institute.get_current
// Returns safe institute information for the user's institute.
// ─────────────────────────────────────────────────────────────────────────
router.post("/institute/current", async (req, res) => {
  try {
    const ctx = extractUserContext(req.body);

    const config = await InstitutionConfig.findOne(
      { institutionId: ctx.instituteName.toLowerCase() },
      {
        institutionId: 1, displayName: 1, shortName: 1, logoUrl: 1, websiteUrl: 1,
        country: 1, timezone: 1, programTypes: 1, degreeTypes: 1,
        "academicCalendar.currentYear": 1, "academicCalendar.yearType": 1,
        accreditationFrameworks: 1,
      }
    ).lean();

    if (!config) {
      // Graceful fallback — institute may not have a config record yet
      return res.json({
        success: true,
        institute: {
          institute_id:  ctx.instituteName,
          display_name:  ctx.instituteName,
          academic_year: null,
        },
      });
    }

    res.json({
      success: true,
      institute: {
        institute_id:  config.institutionId,
        display_name:  config.displayName,
        short_name:    config.shortName,
        country:       config.country,
        timezone:      config.timezone,
        program_types: config.programTypes,
        academic_year: config.academicCalendar?.currentYear || null,
        year_type:     config.academicCalendar?.yearType    || null,
        accreditation_frameworks: (config.accreditationFrameworks || [])
          .filter(f => f.active)
          .map(f => ({ id: f.id, name: f.name, grade: f.grade })),
        // NEVER: API keys, internal config, private settings
      },
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    logger.error("[internalAI] institute/current error", { err: err.message });
    res.status(500).json({ error: "Failed to retrieve institute information." });
  }
});

module.exports = router;
