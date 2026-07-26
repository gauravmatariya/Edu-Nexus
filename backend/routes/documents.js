/**
 * routes/documents.js — Document Lifecycle endpoints.
 *
 * Replaces disconnected uploads. 
 * POST /api/documents/upload -> Creates SourceDocument
 * POST /api/documents/:documentId/analyze -> Python AI analysis
 * POST /api/documents/:documentId/generate-modules -> Transactional module creation
 */
const express = require("express");
const multer = require("multer");
const axios = require("axios");
const FormData = require("form-data");
const mongoose = require("mongoose");
const router = express.Router();

const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const SourceDocument = require("../models/SourceDocument");
const { Module } = require("../models/Module");
const logger = require("../utils/logger");

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8000/api/v1";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
});

function slugify(value, fallback = "module") {
  return String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/(^_|_$)/g, "")
    .substring(0, 64) || fallback;
}

// Ensure unique Module ID across the DB
async function generateUniqueModuleId(session, baseValue) {
  const base = slugify(baseValue);
  let moduleId = base;
  let counter = 1;
  while (await Module.exists({ moduleId }).session(session)) {
    moduleId = `${base}_${counter}`;
    counter += 1;
  }
  return moduleId;
}

// ── POST /upload ────────────────────────────────────────────────────────
router.post("/upload", authenticateToken, upload.single("document"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No document uploaded." });

    const documentId = "DOC-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 6).toUpperCase();

    const doc = new SourceDocument({
      documentId,
      originalName: req.file.originalname,
      fileType: req.file.originalname.split('.').pop().toLowerCase(),
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      fileData: req.file.buffer, // Consider external storage for production
      uploadedBy: req.user._id || null,
      uploadedByUserId: req.user.userId,
      instituteName: req.user.instituteName || "",
      status: "UPLOADED",
    });

    await doc.save();
    logger.info("Document Lifecycle", `Uploaded new document: ${documentId}`, { documentId });

    // Do not return fileData buffer in JSON
    const docResponse = doc.toObject();
    delete docResponse.fileData;

    res.status(201).json(docResponse);
  } catch (err) {
    logger.error("Document Lifecycle", "Upload failed", { error: err.message, stack: err.stack });
    res.status(500).json({ 
      error: {
        code: "UPLOAD_FAILED",
        stage: "UPLOAD",
        message: "Failed to upload document.",
        details: err.message
      }
    });
  }
});

// ── POST /:documentId/analyze ───────────────────────────────────────────
router.post("/:documentId/analyze", authenticateToken, async (req, res) => {
  try {
    const { documentId } = req.params;
    const doc = await SourceDocument.findOne({ documentId });
    if (!doc) return res.status(404).json({ error: "Document not found." });

    doc.status = "ANALYZING";
    await doc.save();

    logger.info("Document Lifecycle", `Forwarding ${documentId} to AI Engine...`, { documentId });

    const form = new FormData();
    form.append("document", doc.fileData, {
      filename: doc.originalName,
      contentType: doc.mimeType,
    });

    try {
      const response = await axios.post(`${PYTHON_AI_URL}/document/analyze`, form, {
        headers: { 
            ...form.getHeaders(),
            "x-api-key": process.env.AI_ENGINE_API_KEY || "super_secret_internal_key"
        },
        maxBodyLength: Infinity,
        timeout: 180000, 
      });

      const aiResult = response.data;
      doc.aiAnalysisResult = aiResult;
      doc.status = "ANALYZED";
      await doc.save();

      logger.info("Document Lifecycle", `Analysis complete for ${documentId}`, { documentId });
      return res.json({ success: true, aiResult, documentId });

    } catch (aiErr) {
      doc.status = "FAILED";
      doc.statusMessage = aiErr.message;
      await doc.save();
      
      logger.error("Document Lifecycle", "AI Engine error", { 
        documentId, 
        error: aiErr.message,
        stage: "AI_ANALYZE_EXTERNAL"
      });
      return res.status(502).json({ 
        error: {
          code: "AI_ENGINE_FAILED",
          stage: "ANALYZE",
          message: "AI analysis failed.",
          details: aiErr.message
        } 
      });
    }
  } catch (err) {
    logger.error("Document Lifecycle", "Analyze route failed", { error: err.message, stack: err.stack });
    res.status(500).json({ 
      error: {
        code: "ANALYZE_ROUTE_ERROR",
        stage: "ANALYZE",
        message: "Analysis request failed.",
        details: err.message
      } 
    });
  }
});

// ── POST /:documentId/generate-modules ──────────────────────────────────
router.post("/:documentId/generate-modules", authenticateToken, authorizeRoles("admin", "super_admin", "university_admin", "institute_admin"), async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { documentId } = req.params;
    const { modules } = req.body; // Array of module definitions to create

    if (!Array.isArray(modules) || modules.length === 0) {
      throw new Error("No modules provided for generation.");
    }

    const doc = await SourceDocument.findOne({ documentId }).session(session);
    if (!doc) throw new Error("Source document not found.");

    doc.status = "GENERATING";
    await doc.save({ session });

    const createdIds = [];
    const createdModules = [];
    const createdObjectIds = [];

    for (const modDef of modules) {
      // Intelligent Deduplication & Knowledge Base Integration
      let existingMod = await Module.findOne({ 
        name: modDef.name, 
        instituteName: req.user.instituteName 
      }).session(session);

      let finalMod;
      if (existingMod) {
        // Version bump
        const currentVersion = existingMod.version || 1;
        existingMod.versionHistory.push({
           version: currentVersion,
           editedAt: new Date(),
           editedBy: req.user._id,
           changes: "AI re-analysis & knowledge base merge"
        });
        existingMod.version = currentVersion + 1;
        
        // Semantic merge: retain existing fields, add new ones
        const existingFieldNames = existingMod.fields.map(f => f.name);
        for (const newField of modDef.fields) {
            if (!existingFieldNames.includes(newField.name)) {
                existingMod.fields.push(newField);
            }
        }
        existingMod.sourceDocumentId = documentId;
        existingMod.aiConfidence = modDef.metadata?.confidence || 100;
        await existingMod.save({ session });
        finalMod = existingMod;
      } else {
        const safeId = await generateUniqueModuleId(session, modDef.name || "module");
        const newMod = await Module.create([{
          moduleId: safeId,
          name: modDef.name,
          icon: modDef.icon || "📋",
          sheetSection: modDef.name,
          fields: modDef.fields,
          isDefault: false,
          createdBy: req.user._id || null,
          instituteName: req.user.instituteName || "",
          role_access: ["faculty", "student"],
          hasTemplate: true,
          version: 1,
          sourceDocumentId: documentId,
          aiConfidence: modDef.metadata?.confidence || 100,
          isKnowledgeBase: true
        }], { session });
        finalMod = newMod[0];
      }

      createdIds.push(finalMod.moduleId);
      createdObjectIds.push(finalMod._id);
      createdModules.push(finalMod);
    }
    // Create Bundle
    const Bundle = require("../models/Bundle");
    const BUNDLE_GRADIENTS = [
      { grad: "linear-gradient(135deg,#f59e0b,#ef4444)", color: "#f59e0b" },
      { grad: "linear-gradient(135deg,#10b981,#06b6d4)", color: "#10b981" },
      { grad: "linear-gradient(135deg,#8b5cf6,#ec4899)", color: "#8b5cf6" },
      { grad: "linear-gradient(135deg,#3b82f6,#6366f1)", color: "#3b82f6" },
      { grad: "linear-gradient(135deg,#14b8a6,#22d3ee)", color: "#14b8a6" },
    ];
    const gradPick = BUNDLE_GRADIENTS[Math.floor(Math.random() * BUNDLE_GRADIENTS.length)];

    const bundleName = req.body.bundleName || (doc.originalName ? doc.originalName.replace(/\.[^/.]+$/, "") : "AI Generated Bundle");
    const newBundle = await Bundle.create([{
      name: bundleName,
      icon: "AI",
      subtitle: `AI Generated - ${createdIds.length} module${createdIds.length !== 1 ? "s" : ""}`,
      accentGrad: gradPick.grad,
      accentColor: gradPick.color,
      createdByUserId: (req.user._id || req.user.userId || "").toString(),
      instituteName: req.user.instituteName || "",
    }], { session });

    // Link modules to Bundle
    await Module.updateMany(
      { _id: { $in: createdObjectIds } },
      { $set: { bundleId: newBundle[0]._id.toString() } },
      { session }
    );

    // Link modules to document
    doc.linkedModules = [...new Set([...(doc.linkedModules || []), ...createdIds])];
    doc.status = "MODULES_GENERATED";
    await doc.save({ session });

    await session.commitTransaction();
    logger.info("Document Lifecycle", `Successfully generated ${createdIds.length} modules and Bundle ${newBundle[0]._id} for ${documentId}`, {
      documentId,
      createdModules: createdIds.length
    });
    
    // Invalidate caches if needed (mocked here)
    const cache = require("../config/cache");
    if (cache && typeof cache.del === "function") {
      cache.del(`modules_inst_${req.user.instituteName}`);
    }

    res.status(201).json({ success: true, createdModuleIds: createdIds, documentId });

  } catch (err) {
    await session.abortTransaction();
    logger.error("Document Lifecycle", "Module generation failed", {
      documentId,
      error: err.message,
      stack: err.stack,
      stage: "GENERATE_MODULES"
    });
    res.status(500).json({ 
      error: {
        code: "GENERATE_FAILED",
        stage: "GENERATE_MODULES",
        message: "Module generation failed. Transaction aborted.", 
        details: err.message
      }
    });
  } finally {
    session.endSession();
  }
});

module.exports = router;
