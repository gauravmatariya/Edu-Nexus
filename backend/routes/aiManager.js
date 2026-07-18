/**
 * routes/aiManager.js — AI Manager API routes.
 *
 * POST /analyze-document — Upload a document for AI-powered analysis.
 *   Returns structured module definitions ready for bundle creation.
 *
 * Protected by JWT auth + role authorization.
 * File upload via multer (memory storage, 50MB limit).
 */

const express  = require("express");
const multer   = require("multer");
const router   = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const { analyzeDocument, isConfigured }     = require("../services/ai");
const cache = require("../config/cache");

// ── Multer config for AI document uploads ──────────────────────────────────
const AI_ALLOWED_MIMES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv",
  "application/csv",
  "text/plain",
  "text/rtf",
  "application/rtf",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.text",
  "text/tab-separated-values",
  "image/jpeg",
  "image/png",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/bmp",
  "image/tiff",
  "application/octet-stream", // fallback for unusual file types
]);

const aiUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (req, file, cb) => {
    if (AI_ALLOWED_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

// ── POST /analyze-document ─────────────────────────────────────────────────
router.post(
  "/analyze-document",
  authenticateToken,
  authorizeRoles("admin", "super_admin", "university_admin", "institute_admin", "faculty"),
  (req, res, next) => {
    aiUpload.single("document")(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({ error: "Document too large. Maximum size is 50MB." });
        }
        return res.status(400).json({ error: err.message || "File upload failed." });
      }
      next();
    });
  },
  async (req, res) => {
    try {
      // Check if AI is configured
      if (!isConfigured()) {
        return res.status(503).json({
          error: "AI service is not configured. Please set OPENROUTER_API_KEY in the server environment.",
        });
      }

      // Validate file
      if (!req.file) {
        return res.status(400).json({ error: "No document uploaded." });
      }

      const { buffer, originalname, mimetype } = req.file;

      console.log("[AI Route] Document analysis requested by user %s: %s (%s, %d bytes)",
        req.user.userId, originalname, mimetype, buffer.length);

      // Run analysis pipeline
      const result = await analyzeDocument(buffer, originalname, mimetype);

      // Save Template Memory (Phase 3)
      const ModuleTemplate = require("../models/ModuleTemplate");
      let templateId = null;
      try {
        const template = await ModuleTemplate.create({
          moduleId: "temp_" + Date.now().toString(36), // Will be updated when module is created
          originalFileName: originalname,
          originalMimeType: mimetype,
          originalFileData: buffer,
          fileSize: buffer.length,
          extractedStructure: result.extractedStructure || null,
        });
        templateId = template._id;
      } catch (tmplErr) {
        console.error("[AI Route] Failed to save template memory:", tmplErr.message);
      }

      return res.json({
        success: true,
        bundleName: result.bundleName,
        modules: result.modules,
        metadata: result.metadata,
        extractedStructure: result.extractedStructure || null,
        templateId: templateId,
      });

    } catch (err) {
      console.error("[AI Route] Analysis failed:", err.message);

      // Map known errors to appropriate HTTP codes
      if (err.message.includes("OPENROUTER_API_KEY")) {
        return res.status(503).json({ error: "AI service not configured. Contact administrator." });
      }
      if (err.message.includes("authentication failed") || err.message.includes("API key")) {
        return res.status(401).json({ error: "AI service authentication failed. Check API key." });
      }
      if (err.message.includes("timeout") || err.message.includes("timed out")) {
        return res.status(504).json({ error: "AI analysis timed out. Try a smaller document." });
      }
      if (err.message.includes("rate limit") || err.message.includes("Rate limit")) {
        return res.status(429).json({ error: "AI service is busy. Please try again in a moment." });
      }
      if (err.message.includes("No text content")) {
        return res.status(400).json({ error: err.message });
      }
      if (err.message.includes("invalid JSON") || err.message.includes("no valid modules")) {
        return res.status(502).json({ error: "AI returned unexpected results. Please retry." });
      }

      return res.status(500).json({ error: err.message || "Document analysis failed." });
    }
  }
);

// ── POST /change-template/:moduleId ─────────────────────────────────────────
router.post(
  "/change-template/:moduleId",
  authenticateToken,
  authorizeRoles("admin", "super_admin", "university_admin", "institute_admin"),
  (req, res, next) => {
    aiUpload.single("document")(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({ error: "Document too large. Maximum size is 50MB." });
        }
        return res.status(400).json({ error: err.message || "File upload failed." });
      }
      next();
    });
  },
  async (req, res) => {
    try {
      const { moduleId } = req.params;
      if (!req.file) return res.status(400).json({ error: "No document uploaded." });

      const { buffer, originalname, mimetype } = req.file;

      // Analyze new document to extract fields & structure
      const result = await analyzeDocument(buffer, originalname, mimetype);
      if (!result || !result.modules || result.modules.length === 0) {
        return res.status(400).json({ error: "Could not extract module structure from this template." });
      }

      const newModuleDef = result.modules[0]; // Assuming one main module
      if (!Array.isArray(newModuleDef.fields) || newModuleDef.fields.length === 0) {
        return res.status(400).json({ error: "Could not detect editable fields in this template." });
      }

      // Save Template Memory
      const ModuleTemplate = require("../models/ModuleTemplate");
      const template = await ModuleTemplate.findOneAndUpdate(
        { moduleId },
        {
          originalFileName: originalname,
          originalMimeType: mimetype,
          originalFileData: buffer,
          fileSize: buffer.length,
          extractedStructure: result.extractedStructure || null,
          $inc: { version: 1 }
        },
        { upsert: true, new: true }
      );

      const Module = require("../models/Module");
      const existingModule = await Module.findOne({ moduleId });
      if (!existingModule) {
        return res.status(404).json({ error: "Module not found." });
      }

      existingModule.fields = newModuleDef.fields;
      existingModule.hasTemplate = true;
      existingModule.templateVersion = template.version;
      await existingModule.save();

      const AssignedModule = require("../models/AssignedModule");
      await AssignedModule.updateMany(
        { moduleId },
        {
          $set: {
            moduleFields: newModuleDef.fields,
            moduleName: existingModule.name,
            moduleIcon: existingModule.icon,
          },
        }
      );

      cache.invalidatePrefix("modules_");
      cache.invalidatePrefix("records_");

      return res.json({
        success: true,
        message: "Template updated successfully.",
        newFields: newModuleDef.fields,
        module: existingModule,
        templateVersion: template.version
      });
    } catch (err) {
      console.error("[AI Route] Change template failed:", err.message);
      return res.status(500).json({ error: err.message || "Template change failed." });
    }
  }
);

// ── GET /status — Check AI service availability ────────────────────────────
router.get(
  "/status",
  authenticateToken,
  (req, res) => {
    const fallbacks = (process.env.AI_MODEL_FALLBACK || process.env.AI_MODEL_FALLBACKS || "")
      .split(",").map(s => s.trim()).filter(Boolean);
    res.json({
      configured: isConfigured(),
      model: process.env.AI_MODEL || "google/gemini-2.0-flash-001",
      fallbackModels: fallbacks,
      baseUrl: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
      maxFileSize: 50 * 1024 * 1024,
    });
  }
);

// ── GET /test — Test AI service connectivity (for admins) ──────────────────
router.get(
  "/test",
  authenticateToken,
  authorizeRoles("admin", "super_admin"),
  async (req, res) => {
    try {
      if (!isConfigured()) {
        return res.status(503).json({ error: "AI service is not configured." });
      }

      // Re-import the client directly to use chatCompletion for testing
      const { chatCompletion } = require("../services/ai/openRouterClient");
      
      const responseText = await chatCompletion(
        "You are a helpful assistant.",
        "Hello! Please respond with a valid JSON object containing a 'message' and the 'model' you are using (which should be Gemini 2.0 Flash Free).",
        { response_format: { type: "json_object" } }
      );

      let parsed;
      try {
        parsed = JSON.parse(responseText);
      } catch (err) {
        parsed = { rawText: responseText };
      }

      res.json({ success: true, response: parsed });
    } catch (err) {
      console.error("[AI Route] Test failed:", err.message);
      res.status(500).json({ error: err.message || "Test failed" });
    }
  }
);

module.exports = router;
