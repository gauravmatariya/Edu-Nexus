/**
 * routes/aiManager.js — AI Manager API routes.
 *
 * POST /analyze-document — Proxy document upload to Python AI backend.
 * POST /change-template/:moduleId — Proxy document upload to Python AI backend.
 * GET /status — Proxy status check to Python AI backend.
 * GET /test — Proxy test check to Python AI backend.
 *
 * Protected by JWT auth + role authorization.
 * File upload via multer (memory storage, 50MB limit).
 */

const express  = require("express");
const multer   = require("multer");
const axios    = require("axios");
const FormData = require("form-data");
const router   = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache = require("../config/cache");
const { getBreaker } = require("../utils/circuitBreaker");

const aiBreaker = getBreaker("ai-backend");

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";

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
    // Phase 1: Deprecation notice — callers should migrate to the 3-step
    // lifecycle: POST /api/documents/upload → /:id/analyze → /:id/generate-modules
    res.set("Deprecation", "true");
    res.set("Sunset", "Sat, 01 Jan 2028 00:00:00 GMT");
    res.set("Link", '</api/documents>; rel="successor-version"');

    try {
      if (!req.file) {
        return res.status(400).json({
          error: {
            code: "NO_FILE",
            stage: "UPLOAD",
            message: "No document uploaded.",
            details: "Include a 'document' field in the multipart form.",
          },
        });
      }

      const { buffer, originalname, mimetype } = req.file;

      console.log(
        "[AI Route] Document analysis requested by user %s: %s (%s, %d bytes)",
        req.user.userId, originalname, mimetype, buffer.length
      );

      const form = new FormData();
      form.append("document", buffer, {
        filename: originalname,
        contentType: mimetype,
      });

      // Run analysis pipeline via Python backend
      const response = await axios.post(`${PYTHON_AI_URL}/document/analyze`, form, {
        headers: { 
            ...form.getHeaders(),
            "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key"
        },
        maxBodyLength: Infinity,
        timeout: 180000, // 3 minutes timeout for multi-pass large document analysis
      });

      console.log(`[AI Route] Document analysis complete for user ${req.user.userId}`);
      const result = response.data;

      // Phase 1: Template memory is now ONLY created when a real module is generated
      // via POST /api/documents/:id/generate-modules — no more orphaned temp_ records.

      return res.json({
        success: true,
        bundleName: result.bundleName,
        modules: result.modules,
        metadata: result.metadata,
        extractedStructure: result.extractedStructure || null,
        processingStats: result.processingStats || null,
        templateId: null, // Kept for backward compat; always null from this route now
      });

    } catch (err) {
      if (err.code === "ECONNABORTED") {
        console.error("[AI Route] AI Engine timed out analyzing document.");
        return res.status(504).json({
          error: {
            code: "AI_TIMEOUT",
            stage: "ANALYZE",
            message: "The document analysis timed out. The AI Engine took too long to respond.",
            details: err.message,
          },
        });
      } else if (err.code === "ECONNREFUSED") {
        console.error("[AI Route] AI Engine is unavailable or down.");
        return res.status(503).json({
          error: {
            code: "AI_UNAVAILABLE",
            stage: "ANALYZE",
            message: "The AI Engine is currently unavailable. Please try again later.",
            details: err.message,
          },
        });
      }

      console.error("[AI Route] Analysis failed:", err.response?.data || err.message);

      if (err.response) {
        const status = err.response.status;
        const data = err.response.data;
        const errorCodeMap = {
          401: { code: "AI_AUTH_FAILED",   message: "AI Engine authentication failed. Verify Internal API Key." },
          403: { code: "AI_FORBIDDEN",     message: "AI Engine access forbidden." },
          404: { code: "AI_NOT_FOUND",     message: "AI Engine endpoint or model not found." },
          408: { code: "AI_TIMEOUT",       message: "AI Engine request timeout." },
          413: { code: "PAYLOAD_TOO_LARGE",message: "Document payload too large for AI Engine." },
          422: { code: "AI_FORMAT_ERROR",  message: "AI Engine could not process document format." },
          429: { code: "AI_RATE_LIMIT",    message: "AI Engine rate limit exceeded. Please wait." },
          502: { code: "AI_PROVIDER_DOWN", message: "AI Provider (OpenRouter) is down or failing." },
          503: { code: "AI_PROVIDER_DOWN", message: "AI Provider (OpenRouter) is down or failing." },
          504: { code: "AI_PROVIDER_DOWN", message: "AI Provider (OpenRouter) is down or failing." },
        };
        const mapped = errorCodeMap[status] || { code: "AI_ENGINE_ERROR", message: "AI Engine returned an error." };
        return res.status(status).json({
          error: { code: mapped.code, stage: "ANALYZE", message: mapped.message, details: data },
        });
      }

      return res.status(500).json({
        error: {
          code: "AI_CONNECTION_FAILED",
          stage: "ANALYZE",
          message: "Failed to connect to Python AI Engine.",
          details: err.message,
        },
      });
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

      const form = new FormData();
      form.append("document", buffer, {
        filename: originalname,
        contentType: mimetype,
      });

      // Analyze new document via Python backend
      const response = await axios.post(`${PYTHON_AI_URL}/document/analyze`, form, {
        headers: { 
            ...form.getHeaders(),
            "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key"
        },
        maxBodyLength: Infinity,
        timeout: 90000, // 90 seconds timeout for large documents
      });

      const result = response.data;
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
      if (err.code === "ECONNABORTED") {
        console.error("[AI Route] AI Engine timed out analyzing document template.");
        return res.status(504).json({ error: "The document analysis timed out. The AI Engine took too long to respond." });
      } else if (err.code === "ECONNREFUSED") {
        console.error("[AI Route] AI Engine is unavailable or down.");
        return res.status(503).json({ error: "The AI Engine is currently unavailable. Please try again later." });
      }
      console.error("[AI Route] Change template failed:", err.response?.data || err.message);
      
      if (err.response) {
        const status = err.response.status;
        const data = err.response.data;
        
        switch(status) {
          case 401:
            return res.status(502).json({ error: "AI Engine authentication failed. Verify Internal API Key.", ...data });
          case 403:
            return res.status(403).json({ error: "AI Engine access forbidden.", ...data });
          case 404:
            return res.status(404).json({ error: "AI Engine endpoint or model not found.", ...data });
          case 408:
            return res.status(408).json({ error: "AI Engine request timeout.", ...data });
          case 413:
            return res.status(413).json({ error: "Document payload too large for AI Engine.", ...data });
          case 422:
            return res.status(422).json({ error: "AI Engine could not process document format.", ...data });
          case 429:
            return res.status(429).json({ error: "AI Engine rate limit exceeded. Please wait.", ...data });
          case 502:
          case 503:
          case 504:
            return res.status(status).json({ error: "AI Provider (OpenRouter) is down or failing.", ...data });
          default:
            return res.status(status).json({ error: "AI Engine returned an error.", ...data });
        }
      }
      return res.status(500).json({ error: "Template change failed connecting to AI Engine." });
    }
  }
);

// ── GET /status — Check AI service availability ────────────────────────────
router.get(
  "/status",
  authenticateToken,
  async (req, res) => {
    try {
      const response = await axios.get(`${PYTHON_AI_URL}/status`, {
        headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" }
      });
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Route] Status check failed:", err.message);
      return res.json({
        configured: false,
        model: "offline",
        fallbackModels: [],
        baseUrl: "offline",
        maxFileSize: 50 * 1024 * 1024,
      });
    }
  }
);

// ── GET /test — Test AI service connectivity (for admins) ──────────────────
router.get(
  "/test",
  authenticateToken,
  authorizeRoles("admin", "super_admin"),
  async (req, res) => {
    try {
      const response = await axios.get(`${PYTHON_AI_URL}/test`, {
        headers: { "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key" }
      });
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Route] Test failed:", err.response?.data || err.message);
      if (err.response) {
        return res.status(err.response.status).json(err.response.data);
      }
      return res.status(500).json({ error: "Test failed connecting to AI Engine." });
    }
  }
);

module.exports = router;

// ── Analytics Intelligence Proxy (re-exported from aiManager for /api/ai prefix) ──
const analyticsProxyRouter = express.Router();

analyticsProxyRouter.post("/insights", authenticateToken, async (req, res) => {
  try {
    const response = await axios.post(`${PYTHON_AI_URL}/analytics/insights`, req.body, {
      headers: { "Content-Type": "application/json", "X-API-Key": process.env.AI_BACKEND_API_KEY || "" },
      timeout: 30000,
    });
    return res.json(response.data);
  } catch (err) {
    console.error("[Analytics Proxy] Insights error:", err.response?.data || err.message);
    return res.status(err.response?.status || 500).json(
      err.response?.data || { error: "AI insights generation failed." }
    );
  }
});

analyticsProxyRouter.post("/forecast", authenticateToken, async (req, res) => {
  try {
    const response = await axios.post(`${PYTHON_AI_URL}/analytics/forecast`, req.body, {
      headers: { "Content-Type": "application/json", "X-API-Key": process.env.AI_BACKEND_API_KEY || "" },
      timeout: 30000,
    });
    return res.json(response.data);
  } catch (err) {
    console.error("[Analytics Proxy] Forecast error:", err.response?.data || err.message);
    return res.status(err.response?.status || 500).json(
      err.response?.data || { error: "AI forecast generation failed." }
    );
  }
});

analyticsProxyRouter.post("/accreditation-narrative", authenticateToken, async (req, res) => {
  try {
    const response = await axios.post(`${PYTHON_AI_URL}/analytics/accreditation-narrative`, req.body, {
      headers: { "Content-Type": "application/json", "X-API-Key": process.env.AI_BACKEND_API_KEY || "" },
      timeout: 20000,
    });
    return res.json(response.data);
  } catch (err) {
    console.error("[Analytics Proxy] Narrative error:", err.response?.data || err.message);
    return res.status(err.response?.status || 500).json(
      err.response?.data || { error: "Narrative generation failed." }
    );
  }
});

module.exports.analyticsProxy = analyticsProxyRouter;

// ── Phase 6 Intelligence Router ─────────────────────────────────────────────

const intelligenceRouter = express.Router();
const AI_API_KEY = process.env.AI_ENGINE_API_KEY || "super_secret_internal_key";

const aiHeaders = () => ({
  "Content-Type": "application/json",
  "X-API-Key": AI_API_KEY,
});

/**
 * GET /api/ai/recommendations
 * Context-aware proactive recommendations for the current user + view.
 */
intelligenceRouter.get(
  "/recommendations",
  authenticateToken,
  async (req, res) => {
    try {
      const { view, moduleId, formId, sectionId, docCategory } = req.query;
      const payload = {
        user_id:      req.user.userId,
        institute_id: req.user.instituteName || "",
        role:         req.user.role,
        department:   req.user.department || null,
        module_id:    moduleId   || null,
        form_id:      formId     || null,
        section_id:   sectionId  || null,
        current_view: view       || null,
        document_category: docCategory || null,
      };
      const response = await aiBreaker.fire(async () =>
        axios.post(`${PYTHON_AI_URL}/intelligence/recommendations`, payload, {
          headers: aiHeaders(), timeout: 15000,
        })
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] recommendations error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Failed to fetch recommendations." }
      );
    }
  }
);

/**
 * POST /api/ai/semantic-search
 * AI-powered semantic search with LLM query expansion.
 */
intelligenceRouter.post(
  "/semantic-search",
  authenticateToken,
  async (req, res) => {
    try {
      const { query, limit = 10, filters } = req.body;
      if (!query) return res.status(400).json({ error: "query is required." });

      const payload = {
        query,
        institute_id: req.user.instituteName || "",
        role:         req.user.role,
        limit:        Math.min(limit, 20),
        filters:      filters || null,
      };
      const response = await aiBreaker.fire(async () =>
        axios.post(`${PYTHON_AI_URL}/intelligence/search`, payload, {
          headers: aiHeaders(), timeout: 20000,
        })
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] semantic-search error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Semantic search failed." }
      );
    }
  }
);

/**
 * GET /api/ai/accreditation-readiness
 * Returns criterion-level NAAC/NIRF/NBA readiness scores.
 */
intelligenceRouter.get(
  "/accreditation-readiness",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { frameworks = "NAAC,NIRF,NBA" } = req.query;
      const instituteId = req.user.instituteName || "";
      const response = await aiBreaker.fire(async () =>
        axios.get(
          `${PYTHON_AI_URL}/intelligence/accreditation/${encodeURIComponent(instituteId)}?frameworks=${frameworks}`,
          { headers: aiHeaders(), timeout: 25000 }
        )
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] accreditation-readiness error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Accreditation readiness computation failed." }
      );
    }
  }
);

/**
 * GET /api/ai/predictions
 * Returns active proactive predictions for this institution.
 */
intelligenceRouter.get(
  "/predictions",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const instituteId = req.user.instituteName || "";
      // Trigger fresh predictions and return
      const payload = {
        institute_id: instituteId,
        user_id:      req.user.userId,
        role:         req.user.role,
        department:   req.user.department || null,
      };
      const response = await aiBreaker.fire(async () =>
        axios.post(`${PYTHON_AI_URL}/intelligence/cycle`, payload, {
          headers: aiHeaders(), timeout: 30000,
        })
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] predictions error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Prediction generation failed." }
      );
    }
  }
);

/**
 * GET /api/ai/anomalies
 * Returns active anomalies with explanations.
 */
intelligenceRouter.get(
  "/anomalies",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { scan = "false" } = req.query;
      const instituteId = req.user.instituteName || "";
      const endpoint = scan === "true" ? "scan" : "active";
      const response = await aiBreaker.fire(async () =>
        axios.get(`${PYTHON_AI_URL}/anomaly/${endpoint}/${encodeURIComponent(instituteId)}`, {
          headers: aiHeaders(), timeout: 30000,
        })
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] anomalies error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Anomaly retrieval failed." }
      );
    }
  }
);

/**
 * POST /api/ai/field-suggest
 * AI-powered field value suggestion for form fields.
 */
intelligenceRouter.post(
  "/field-suggest",
  authenticateToken,
  async (req, res) => {
    try {
      const { fieldKey, fieldLabel, fieldType, moduleCategory, historicalValues } = req.body;
      if (!fieldKey) return res.status(400).json({ error: "fieldKey is required." });

      const payload = {
        field_key:         fieldKey,
        field_label:       fieldLabel || fieldKey,
        field_type:        fieldType  || "text",
        module_category:   moduleCategory || "",
        historical_values: historicalValues || [],
        department:        req.user.department || "",
        academic_year:     new Date().getFullYear().toString(),
        institute_id:      req.user.instituteName || "",
        user_id:           req.user.userId,
        role:              req.user.role,
      };
      const response = await aiBreaker.fire(async () =>
        axios.post(`${PYTHON_AI_URL}/autofill/field-suggest`, payload, {
          headers: aiHeaders(), timeout: 15000,
        })
      );
      return res.json(response.data);
    } catch (err) {
      console.error("[AI Intelligence] field-suggest error:", err.message);
      return res.status(err.response?.status || 500).json(
        err.response?.data || { error: "Field suggestion failed." }
      );
    }
  }
);

module.exports.intelligenceRouter = intelligenceRouter;
