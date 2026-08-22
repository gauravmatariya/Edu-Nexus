/**
 * routes/documents.js — Document Lifecycle endpoints.
 *
 * Phase 1 Stabilization: Single source of truth for document processing.
 * Phase 3 Enhancement: Deterministic module generation with Knowledge Base learning,
 *   full semantic field schema, cross-reference storage, and RevisionHistory.
 *
 * GET  /api/documents                          -> List documents for current institution
 * POST /api/documents/upload                   -> Creates SourceDocument (step 1)
 * GET  /api/documents/:documentId/status       -> Poll document lifecycle state
 * POST /api/documents/:documentId/analyze      -> Python AI analysis (step 2)
 * POST /api/documents/:documentId/generate-modules -> Transactional module creation (step 3)
 *
 * All logger calls use the standard 2-argument winston signature:
 *   logger.info("message", { meta })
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
const RevisionHistory = require("../models/RevisionHistory");
const moduleIntelligence = require("../services/moduleIntelligence");
const logger = require("../utils/logger");
const crypto = require("crypto");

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

// Ensure unique Module ID across the DB (within a transaction session)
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

/**
 * Phase 3: Map an AI-enriched field dict to the Mongoose fieldSchema format.
 * Safely handles both Phase 3 (fully enriched) and legacy (name+label+type) shapes.
 */
function _mapField(field) {
  return {
    name:            field.name || slugify(field.label || "field"),
    label:           field.label || field.name || "",
    type:            field.type || "text",
    required:        Boolean(field.required),
    options:         Array.isArray(field.options) ? field.options : [],
    // Phase 3 enrichment fields (stored but optional — schema has defaults)
    standardKey:     field.standardKey || "",
    semanticRole:    field.semanticRole || "descriptive",
    sourceRef:       field.sourceRef   || {},
    confidence:      typeof field.confidence === "number" ? field.confidence : 80,
    inferredOptions: Array.isArray(field.inferredOptions) ? field.inferredOptions : [],
    // Smart Data Preservation: sample values from the imported file
    sampleValues:    Array.isArray(field.sampleValues) ? field.sampleValues : [],
  };
}

// ── GET / — Document history list for the current institution ───────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { limit = 20, status } = req.query;
    const filter = { instituteName: req.user.instituteName || "" };
    if (status) filter.status = status;

    const docs = await SourceDocument.find(filter)
      .select("-fileData") // Never return binary payload in list
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .lean();

    return res.json({ success: true, documents: docs, count: docs.length });
  } catch (err) {
    logger.error("Document Lifecycle: list failed", { error: err.message, stack: err.stack });
    return res.status(500).json({
      error: {
        code: "LIST_FAILED",
        stage: "LIST",
        message: "Failed to retrieve document history.",
        details: err.message,
      },
    });
  }
});

// ── POST /upload ─────────────────────────────────────────────────────────────
router.post("/upload", authenticateToken, upload.single("document"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({
      error: {
        code: "NO_FILE",
        stage: "UPLOAD",
        message: "No document uploaded.",
        details: "Include a 'document' field in the multipart form.",
      },
    });

    const documentId =
      "DOC-" +
      Date.now().toString(36).toUpperCase() +
      Math.random().toString(36).substring(2, 6).toUpperCase();

    const doc = new SourceDocument({
      documentId,
      originalName: req.file.originalname,
      fileType: req.file.originalname.split(".").pop().toLowerCase(),
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      fileData: req.file.buffer,
      uploadedBy: req.user._id || null,
      uploadedByUserId: req.user.userId,
      instituteName: req.user.instituteName || "",
      status: "UPLOADED",
    });

    await doc.save();

    logger.info("Document Lifecycle: upload complete", {
      documentId,
      originalName: req.file.originalname,
      fileSize: req.file.size,
      uploadedByUserId: req.user.userId,
      instituteName: req.user.instituteName,
    });

    // Return document metadata without binary payload
    const docResponse = doc.toObject();
    delete docResponse.fileData;

    res.status(201).json(docResponse);
  } catch (err) {
    logger.error("Document Lifecycle: upload failed", { error: err.message, stack: err.stack });
    res.status(500).json({
      error: {
        code: "UPLOAD_FAILED",
        stage: "UPLOAD",
        message: "Failed to upload document.",
        details: err.message,
      },
    });
  }
});

// ── GET /:documentId/status — Poll document lifecycle state ──────────────────
router.get("/:documentId/status", authenticateToken, async (req, res) => {
  try {
    const { documentId } = req.params;
    const doc = await SourceDocument.findOne({ documentId })
      .select("-fileData")
      .lean();

    if (!doc) {
      return res.status(404).json({
        error: {
          code: "NOT_FOUND",
          stage: "STATUS",
          message: "Document not found.",
          details: `No document with id: ${documentId}`,
        },
      });
    }

    return res.json({
      success: true,
      documentId: doc.documentId,
      status: doc.status,
      statusMessage: doc.statusMessage,
      linkedModules: doc.linkedModules || [],
      linkedBundleId: doc.linkedBundleId || null,
      fileDataCleared: doc.fileDataCleared || false,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    });
  } catch (err) {
    logger.error("Document Lifecycle: status check failed", { error: err.message });
    return res.status(500).json({
      error: {
        code: "STATUS_FAILED",
        stage: "STATUS",
        message: "Failed to retrieve document status.",
        details: err.message,
      },
    });
  }
});

// ── POST /:documentId/analyze ─────────────────────────────────────────────────
router.post("/:documentId/analyze", authenticateToken, async (req, res) => {
  try {
    const { documentId } = req.params;
    const doc = await SourceDocument.findOne({ documentId });
    if (!doc) return res.status(404).json({
      error: {
        code: "NOT_FOUND",
        stage: "ANALYZE",
        message: "Document not found.",
        details: `No document with id: ${documentId}`,
      },
    });

    // Guard: if file data was already cleared (post-generation), cannot re-analyze
    if (doc.fileDataCleared || !doc.fileData) {
      return res.status(409).json({
        error: {
          code: "FILE_DATA_CLEARED",
          stage: "ANALYZE",
          message: "Document binary data has been cleared after generation. Re-upload to analyze again.",
          details: `Document ${documentId} has status: ${doc.status}`,
        },
      });
    }

    doc.status = "ANALYZING";
    await doc.save();

    logger.info("Document Lifecycle: forwarding to AI Engine", {
      documentId,
      originalName: doc.originalName,
      uploadedByUserId: doc.uploadedByUserId,
    });

    const form = new FormData();
    form.append("document", doc.fileData, {
      filename: doc.originalName,
      contentType: doc.mimeType,
    });

    try {
      const response = await axios.post(`${PYTHON_AI_URL}/document/analyze`, form, {
        headers: {
          ...form.getHeaders(),
          "x-api-key": process.env.AI_ENGINE_API_KEY,
        },
        maxBodyLength: Infinity,
        timeout: 180000,
      });

      const aiResult = response.data;

      // Phase 3: Pre-compute duplicate matches for the review UI
      const instituteId = req.user.instituteId || req.user.organizationId || "unknown";
      if (Array.isArray(aiResult.modules)) {
        for (const mod of aiResult.modules) {
          const fieldNames = Array.isArray(mod.fields) 
            ? mod.fields.map(f => f.name || f.label).filter(Boolean)
            : [];
          
          try {
            const matchResult = await moduleIntelligence.findSimilarModules(instituteId, mod.name, fieldNames);
            mod.duplicateMatches = matchResult.match ? [matchResult.match] : [];
          } catch (matchErr) {
            logger.warn("Document Lifecycle: Failed to compute duplicates for module", {
              moduleName: mod.name,
              error: matchErr.message
            });
            mod.duplicateMatches = [];
          }
        }
      }

      doc.aiAnalysisResult = aiResult;
      doc.status = "ANALYZED";
      await doc.save();

      logger.info("Document Lifecycle: AI analysis complete", {
        documentId,
        modulesDetected: aiResult.modules?.length ?? 0,
      });

      return res.json({ success: true, aiResult, documentId });
    } catch (aiErr) {
      doc.status = "FAILED";
      doc.statusMessage = aiErr.message;
      await doc.save();

      logger.error("Document Lifecycle: AI Engine error", {
        documentId,
        error: aiErr.message,
        stage: "AI_ANALYZE_EXTERNAL",
        httpStatus: aiErr.response?.status,
      });

      return res.status(502).json({
        error: {
          code: "AI_ENGINE_FAILED",
          stage: "ANALYZE",
          message: "AI analysis failed.",
          details: aiErr.message,
        },
      });
    }
  } catch (err) {
    logger.error("Document Lifecycle: analyze route error", { error: err.message, stack: err.stack });
    res.status(500).json({
      error: {
        code: "ANALYZE_ROUTE_ERROR",
        stage: "ANALYZE",
        message: "Analysis request failed.",
        details: err.message,
      },
    });
  }
});

// ── POST /:documentId/generate-modules ────────────────────────────────────────
// Transaction order (Phase 1 fix):
//   1. Validate inputs & load SourceDocument
//   2. Create Bundle FIRST (if bundle creation fails, no modules are written)
//   3. Create Modules linked to the Bundle
//   4. Update SourceDocument with linkedModules + linkedBundleId + status
//   5. Commit transaction
//   6. Post-commit: clear fileData to free storage, invalidate caches
//
router.post(
  "/:documentId/generate-modules",
  authenticateToken,
  authorizeRoles("admin", "faculty", "super_admin", "university_admin", "institute_admin"),
  async (req, res) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    let documentId;
    try {
      documentId = req.params.documentId;
      const { modules, crossModuleRelationships = [], duplicateActions = {} } = req.body;

      if (!Array.isArray(modules) || modules.length === 0) {
        throw new Error("No modules provided for generation.");
      }

      const doc = await SourceDocument.findOne({ documentId }).session(session);
      if (!doc) throw new Error("Source document not found.");

      doc.status = "GENERATING";
      await doc.save({ session });

      // ── Step 1: Create Bundle FIRST ────────────────────────────────────────
      const Bundle = require("../models/Bundle");
      const BUNDLE_GRADIENTS = [
        { grad: "linear-gradient(135deg,#f59e0b,#ef4444)", color: "#f59e0b" },
        { grad: "linear-gradient(135deg,#10b981,#06b6d4)", color: "#10b981" },
        { grad: "linear-gradient(135deg,#8b5cf6,#ec4899)", color: "#8b5cf6" },
        { grad: "linear-gradient(135deg,#3b82f6,#6366f1)", color: "#3b82f6" },
        { grad: "linear-gradient(135deg,#14b8a6,#22d3ee)", color: "#14b8a6" },
      ];
      const gradPick = BUNDLE_GRADIENTS[Math.floor(Math.random() * BUNDLE_GRADIENTS.length)];

      const bundleName =
        req.body.bundleName ||
        (doc.originalName ? doc.originalName.replace(/\.[^/.]+$/, "") : "AI Generated Bundle");

      let existingBundle = await Bundle.findOne({
        name: bundleName,
        createdByUserId: (req.user._id || req.user.userId || "").toString(),
        inRecycleBin: { $ne: true }
      }).session(session);

      let newBundle, immutableCollId;
      if (existingBundle) {
        newBundle = existingBundle;
        immutableCollId = existingBundle.immutableCollId || Bundle.generateImmutableCollId();
      } else {
        immutableCollId = Bundle.generateImmutableCollId();
        [newBundle] = await Bundle.create(
          [
            {
              name: bundleName,
              icon: "AI",
              subtitle: `AI Generated - ${modules.length} module${modules.length !== 1 ? "s" : ""}`,
              accentGrad: gradPick.grad,
              accentColor: gradPick.color,
              createdByUserId: (req.user._id || req.user.userId || "").toString(),
              instituteName: req.user.instituteName || "",
              immutableCollId,
            },
          ],
          { session }
        );
      }

      logger.info("Document Lifecycle: bundle created", {
        documentId,
        bundleId: newBundle._id.toString(),
        bundleName,
        targetModuleCount: modules.length,
      });

      // ── Build cross-reference lookup for embedding ─────────────────────────
      // crossModuleRelationships[{fieldKey, modules:[{id, name, fieldName}]}]
      // We convert this into a per-field map: fieldName → {relatedModuleIds, type}
      const crossRefByField = {};
      for (const rel of crossModuleRelationships) {
        for (const m of rel.modules || []) {
          if (!crossRefByField[m.fieldName]) {
            crossRefByField[m.fieldName] = { relatedModuleIds: [], relationshipType: rel.type };
          }
          // Add all other module IDs in this relationship (excluding self — resolved post-create)
          crossRefByField[m.fieldName].__relModules = rel.modules;
        }
      }

      // ── Step 2: Create Modules — strict 1:1 (one entry in modules[] → one DB doc) ──
      const createdIds = [];
      const createdObjectIds = [];
      const createdModules = [];

      for (const modDef of modules) {
        const modName = modDef.name;

        // ── Deduplicate Module Creation ─────────────────────────────────
        let existingMod = await Module.findOne({
          bundleId: newBundle._id.toString(),
          name: modName,
          inRecycleBin: { $ne: true }
        }).session(session);

        let finalMod, safeId;
        if (existingMod) {
          finalMod = existingMod;
          safeId = finalMod.moduleId;
        } else {
          safeId = await generateUniqueModuleId(session, modDef.name || "module");
          const [newMod] = await Module.create(
            [
              {
                moduleId:           safeId,
                name:               modName,
                icon:               modDef.icon || "📋",
                sheetSection:       modName,
                // Phase 3: Full semantic field schema
                fields:             (modDef.fields || []).map(_mapField),
                isDefault:          false,
                createdBy:          req.user._id || null,
                instituteName:      req.user.instituteName || "",
                role_access:        modDef.roleAccess || ["faculty", "student"],
                hasTemplate:        true,
                version:            1,
                sourceDocumentId:   documentId,
                bundleId:           newBundle._id.toString(),
                immutableCollId,
                aiConfidence:       modDef.metadata?.confidence ?? modDef.confidence ?? 100,
                isKnowledgeBase:    true,
                // Phase 3: Semantic classification
                category:           modDef.category || "unknown",
                semanticTags:       modDef.semanticTags || [],
                sourceRef:          modDef.sourceRef || {},
                qualityScore:       modDef.qualityScore ?? 100,
                generatedByPipeline:modDef.metadata?.generatedByPipeline || "enterprise_p3",
                crossReferences:    [],  // Populated below after all IDs are known
                // Smart Data Preservation: store full imported record rows
                importedRecords:    Array.isArray(modDef.importedRecords) ? modDef.importedRecords : [],
                hasImportedData:    Boolean(modDef.hasImportedData) || (Array.isArray(modDef.importedRecords) && modDef.importedRecords.length > 0),
              },
            ],
            { session }
          );
          finalMod = newMod;
        }

        createdIds.push(finalMod.moduleId);
        createdObjectIds.push(finalMod._id);
        createdModules.push(finalMod);

        // Phase 4: Create ModuleTemplate to capture the original Excel file
        if (doc.fileData) {
          const ModuleTemplate = require("../models/ModuleTemplate");
          await ModuleTemplate.create(
            [{
              moduleId: finalMod.moduleId,
              originalFileName: doc.originalName || "GeneratedTemplate",
              originalMimeType: doc.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              originalFileData: doc.fileData,
              fileSize: doc.fileData.length,
              version: 1,
            }],
            { session }
          );
        }
      }

      // ── Step 2b: Embed cross-references now that all module IDs are known ────
      if (crossModuleRelationships.length > 0 && createdModules.length > 0) {
        // Build name→moduleId map
        const nameToModuleId = {};
        for (const m of createdModules) {
          nameToModuleId[m.name] = m.moduleId;
        }

        for (const rel of crossModuleRelationships) {
          const relatedModuleIds = (rel.modules || [])
            .map((m) => nameToModuleId[m.name] || m.id)
            .filter(Boolean);

          for (const m of rel.modules || []) {
            const targetMod = createdModules.find((cm) => cm.name === m.name);
            if (!targetMod) continue;

            // Find if this crossRef already exists
            const alreadyHas = targetMod.crossReferences?.some(
              (cr) => cr.fieldName === m.fieldName
            );
            if (!alreadyHas) {
              targetMod.crossReferences = targetMod.crossReferences || [];
              targetMod.crossReferences.push({
                fieldName: m.fieldName,
                relatedModuleIds: relatedModuleIds.filter((id) => id !== targetMod.moduleId),
                relationshipType: rel.type || "shared_field",
              });
              await Module.updateOne(
                { _id: targetMod._id },
                { $set: { crossReferences: targetMod.crossReferences } },
                { session }
              );
            }
          }
        }
      }

      // ── Step 3: Update SourceDocument ──────────────────────────────────────
      doc.linkedModules = [...new Set([...(doc.linkedModules || []), ...createdIds])];
      doc.linkedBundleId = newBundle._id.toString();
      doc.status = "MODULES_GENERATED";
      doc.statusMessage = `${createdIds.length} module(s) generated successfully.`;
      await doc.save({ session });

      // ── Phase 3: Deterministic count verification ──────────────────────────
      // Count how many we actually needed to create (excluding SKIPped ones)
      const requestedCount = modules.filter(
        (m) => (duplicateActions[m.name] || "") !== "SKIP"
      ).length;

      if (createdIds.length !== requestedCount) {
        throw new Error(
          `Deterministic count mismatch: expected ${requestedCount} module(s), ` +
          `got ${createdIds.length}. Transaction aborted to prevent partial state.`
        );
      }

      // ── Commit ─────────────────────────────────────────────────────────────
      await session.commitTransaction();

      logger.info("Document Lifecycle: modules generated successfully", {
        documentId,
        bundleId: newBundle._id.toString(),
        modulesCreated: createdIds.length,
        moduleIds: createdIds,
        instituteName: req.user.instituteName,
        crossReferences: crossModuleRelationships.length,
      });

      // ── Post-commit: Knowledge Base learning (non-fatal, non-blocking) ─────
      setImmediate(async () => {
        for (let i = 0; i < createdModules.length; i++) {
          const cm = createdModules[i];
          const originalDef = modules.find((m) => m.name === cm.name);
          await moduleIntelligence.learnModule(
            req.user.instituteName,
            {
              name: cm.name,
              category: cm.category || "unknown",
              fields: cm.fields,
              sourceDocumentId: documentId,
              sourceRef: cm.sourceRef || {},
              linkedModuleId: cm.moduleId,
              confidence: cm.aiConfidence || 80,
              qualityScore: cm.qualityScore || 100,
            },
            { changedBy: req.user.userId, reason: "Module created from document upload" }
          );
        }
      });

      // ── Post-commit: Save imported records as ActivityRecords (AI Knowledge) ─
      // This indexes the original file data into the system for autofill + Data Manager.
      setImmediate(async () => {
        try {
          const ActivityRecord = require("../models/ActivityRecord");
          let totalSaved = 0;
          for (let i = 0; i < createdModules.length; i++) {
            const cm = createdModules[i];
            const originalDef = modules[i]; // aligned by creation order
            const importedRows = Array.isArray(originalDef?.importedRecords)
              ? originalDef.importedRecords
              : [];
            if (importedRows.length === 0) continue;

            // Build field name→label reverse map for normalising record keys
            const labelToName = {};
            for (const f of cm.fields || []) {
              if (f.label) labelToName[f.label.trim()] = f.name;
              if (f.name)  labelToName[f.name.trim()]  = f.name;
            }

            const docs = importedRows.map((row) => {
              // Normalise record keys to field.name keys
              const normRow = {};
              for (const [k, v] of Object.entries(row)) {
                const fieldName = labelToName[k.trim()] || k;
                normRow[fieldName] = v;
              }
              return {
                moduleName:       cm.name,
                moduleId:         cm.moduleId,
                sheetSection:     cm.name,
                userUUID:         String(req.user.userId || req.user._id || "system"),
                userId:           req.user._id || null,
                instituteId:      req.user.instituteName || "",
                sourceDocumentId: documentId,
                formFields:       normRow,
                status:           "Draft",
                importedFromFile: true,
              };
            });

            if (docs.length > 0) {
              const crypto = require("crypto");
              const RevisionHistory = require("../models/RevisionHistory");
              
              // To prevent multiple rows in the same import from overwriting the same existing record
              const updatedRecordIds = new Set();

              for (const doc of docs) {
                const existingRecords = await ActivityRecord.find({ 
                  moduleId: doc.moduleId, 
                  userUUID: doc.userUUID,
                  status: { $nin: ["Archived", "Deprecated", "Superseded"] },
                  inRecycleBin: { $ne: true }
                });

                let bestMatch = null;
                let highestOverlap = 0;
                
                const docKeys = Object.keys(doc.formFields).filter(k => doc.formFields[k] != null && doc.formFields[k] !== "");
                
                for (const rec of existingRecords) {
                  if (updatedRecordIds.has(String(rec._id))) continue;
                  
                  let matches = 0;
                  for (const k of docKeys) {
                    if (rec.formFields[k] && String(rec.formFields[k]).trim().toLowerCase() === String(doc.formFields[k]).trim().toLowerCase()) {
                      matches++;
                    }
                  }
                  const overlap = docKeys.length > 0 ? matches / docKeys.length : 0;
                  logger.info(`[DEBUG] docKeys: ${docKeys}, matches: ${matches}, overlap: ${overlap}`);
                  if (overlap > highestOverlap) {
                    highestOverlap = overlap;
                    bestMatch = rec;
                  }
                }
                
                logger.info(`[DEBUG] highestOverlap for doc: ${highestOverlap}`);

                if (bestMatch && highestOverlap === 1) {
                  // Exactly identical, skip
                  updatedRecordIds.add(String(bestMatch._id));
                  continue;
                } else if (bestMatch && highestOverlap >= 0.5) {
                  // It's an update!
                  updatedRecordIds.add(String(bestMatch._id));
                  bestMatch.formFields = doc.formFields;
                  bestMatch.markModified('formFields');
                  bestMatch.version = (bestMatch.version || 1) + 1;
                  await bestMatch.save();
                  
                  const snapshot = { moduleId: bestMatch.moduleId, formFields: doc.formFields, version: bestMatch.version };
                  await RevisionHistory.create({
                    entityId: String(bestMatch._id),
                    entityType: "ActivityRecord",
                    snapshot,
                    version: bestMatch.version,
                    modifiedBy: doc.userUUID,
                    reason: "Updated via AI Import",
                    hash: crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex").substring(0, 32),
                    instituteId: doc.instituteId,
                  }).catch(console.error);
                  
                  totalSaved++;
                } else {
                  // Genuinely new record
                  const newRec = await ActivityRecord.create(doc);
                  updatedRecordIds.add(String(newRec._id));
                  totalSaved++;
                }
              }
            }
          }
          logger.info("Document Lifecycle: imported records saved as ActivityRecords", {
            documentId, totalSaved,
          });
        } catch (recErr) {
          logger.warn("Document Lifecycle: could not save imported records (non-fatal)", {
            documentId, error: recErr.message,
          });
        }
      });

      // ── Post-commit: RevisionHistory (non-fatal) ───────────────────────────
      setImmediate(async () => {
        try {
          const RevisionHistory = require("../models/RevisionHistory");
          const revBatch = createdModules.map((cm) => {
            const snapshot = {
              moduleId: cm.moduleId,
              name: cm.name,
              fields: cm.fields,
              version: cm.version,
              sourceDocumentId: documentId,
            };
            return {
              entityId: cm.moduleId,
              entityType: "Module",
              snapshot,
              version: cm.version || 1,
              modifiedBy: req.user.userId || "system",
              reason: `Generated from document ${documentId}`,
              hash: crypto
                .createHash("sha256")
                .update(JSON.stringify(snapshot))
                .digest("hex")
                .substring(0, 32),
              instituteId: req.user.instituteName || "",
            };
          });
          await RevisionHistory.insertMany(revBatch, { ordered: false });
        } catch (revErr) {
          logger.warn("Document Lifecycle: RevisionHistory write failed (non-fatal)", {
            documentId,
            error: revErr.message,
          });
        }
      });

      // ── Post-commit: free binary storage ──────────────────────────────────
      setImmediate(async () => {
        try {
          await SourceDocument.updateOne(
            { documentId },
            { $set: { fileData: null, fileDataCleared: true } }
          );
          logger.info("Document Lifecycle: fileData cleared post-generation", { documentId });
        } catch (clearErr) {
          logger.warn("Document Lifecycle: could not clear fileData", {
            documentId,
            error: clearErr.message,
          });
        }
      });

      // ── Post-commit: invalidate module caches ─────────────────────────────
      try {
        const cache = require("../config/cache");
        if (cache && typeof cache.invalidatePrefix === "function") {
          cache.invalidatePrefix("modules_");
        }
      } catch (_) {
        // Cache invalidation is best-effort
      }

      return res.status(201).json({
        success: true,
        createdModuleIds: createdIds,
        bundleId: newBundle._id.toString(),
        bundleName,
        documentId,
        modulesCreated: createdIds.length,
        crossReferencesStored: crossModuleRelationships.length,
      });
    } catch (err) {
      await session.abortTransaction();

      logger.error("Document Lifecycle: module generation failed — transaction aborted", {
        documentId,
        error: err.message,
        stack: err.stack,
        stage: "GENERATE_MODULES",
      });

      res.status(500).json({
        error: {
          code: "GENERATE_FAILED",
          stage: "GENERATE_MODULES",
          message: "Module generation failed. Transaction aborted — no partial data was written.",
          details: err.message,
        },
      });
    } finally {
      session.endSession();
    }
  }
);


// ═══════════════════════════════════════════════════════════════════════════
// ENTERPRISE LIFECYCLE ENDPOINTS (Phase: Document Lifecycle Management)
// ═══════════════════════════════════════════════════════════════════════════

const VersionControlService = require("../services/versionControlService");
const IntegrityVerification = require("../services/integrityVerificationService");
const ArchivalEngine        = require("../services/archivalEngine");
const GovernancePolicy      = require("../models/GovernancePolicy");
const ExportRecord_         = require("../models/ExportRecord");

// ── GET /api/documents/:documentId/metadata ───────────────────────────────────
// Returns full institutional metadata for a document.

router.get("/:documentId/metadata", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findOne({
      $or: [{ documentId: req.params.documentId }, { _id: req.params.documentId }],
      instituteName: req.user.instituteName || "",
    })
      .select("-fileData")
      .lean();

    if (!doc) return res.status(404).json({ error: "Document not found" });

    return res.json({ success: true, data: doc });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── PATCH /api/documents/:documentId/metadata ─────────────────────────────────
// Update institutional metadata fields.

router.patch("/:documentId/metadata", authenticateToken, async (req, res) => {
  try {
    const { institutionalMetadata = {}, lifecycle = {}, storagePolicy = {}, tags } = req.body;

    const doc = await SourceDocument.findOne({
      $or: [{ documentId: req.params.documentId }, { _id: req.params.documentId }],
      instituteName: req.user.instituteName || "",
    });

    if (!doc) return res.status(404).json({ error: "Document not found" });

    // Capture snapshot for version control before update
    const previousSnapshot = doc.toObject();

    // Apply updates
    if (institutionalMetadata && Object.keys(institutionalMetadata).length > 0) {
      Object.assign(doc.institutionalMetadata, institutionalMetadata);
    }
    if (lifecycle && Object.keys(lifecycle).length > 0) {
      Object.assign(doc.lifecycle, lifecycle);
    }
    if (storagePolicy && Object.keys(storagePolicy).length > 0) {
      Object.assign(doc.storagePolicy, storagePolicy);
    }
    if (tags && Array.isArray(tags)) {
      doc.institutionalMetadata.tags = tags;
    }

    doc.currentVersion = (doc.currentVersion || 1) + 1;
    doc.revisionCount  = (doc.revisionCount || 0) + 1;
    await doc.save();

    // Create revision snapshot (non-fatal)
    const actor = { userId: req.user.userId, username: req.user.username || "", instituteName: doc.instituteName };
    VersionControlService.snapshot("SourceDocument", doc, actor,
      "Institutional metadata updated", { previousSnapshot, changeSource: "admin_edit" }).catch(() => {});

    const docResponse = doc.toObject();
    delete docResponse.fileData;
    return res.json({ success: true, data: docResponse });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/documents/:documentId/history ────────────────────────────────────
// Paginated revision history for a document.

router.get("/:documentId/history", authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, includeSnapshot = "false" } = req.query;

    const doc = await SourceDocument.findOne({
      $or: [{ documentId: req.params.documentId }, { _id: req.params.documentId }],
    }).select("_id instituteName").lean();

    if (!doc) return res.status(404).json({ error: "Document not found" });

    // Institute scoping
    if (doc.instituteName && doc.instituteName !== req.user.instituteName &&
        !["super_admin", "university_admin"].includes(req.user.role)) {
      return res.status(403).json({ error: "Access denied" });
    }

    const result = await VersionControlService.history(
      "SourceDocument",
      String(doc._id),
      { page: parseInt(page), limit: parseInt(limit), includeSnapshot: includeSnapshot === "true" }
    );

    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/documents/:documentId/diff ───────────────────────────────────────
// Field-level diff between two versions.
// Query: ?versionA=1&versionB=3

router.get("/:documentId/diff", authenticateToken, async (req, res) => {
  try {
    const { versionA, versionB } = req.query;
    if (!versionA || !versionB) {
      return res.status(400).json({ error: "Both versionA and versionB query params are required" });
    }

    const doc = await SourceDocument.findOne({
      $or: [{ documentId: req.params.documentId }, { _id: req.params.documentId }],
    }).select("_id instituteName").lean();

    if (!doc) return res.status(404).json({ error: "Document not found" });

    const result = await VersionControlService.diff(
      "SourceDocument",
      String(doc._id),
      parseInt(versionA),
      parseInt(versionB)
    );

    return res.json({ success: true, data: result });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/documents/:documentId/restore/:version ─────────────────────────
// Restore a document to a previous version.

router.post("/:documentId/restore/:version", authenticateToken, async (req, res) => {
  try {
    const { documentId, version } = req.params;

    const doc = await SourceDocument.findOne({
      $or: [{ documentId }, { _id: documentId }],
      instituteName: req.user.instituteName || "",
    });

    if (!doc) return res.status(404).json({ error: "Document not found" });

    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      instituteName: req.user.instituteName || "",
    };

    const restored = await VersionControlService.restore(
      "SourceDocument",
      String(doc._id),
      parseInt(version),
      actor,
      SourceDocument
    );

    logAuditAsync("document_version_restored", req.user.userId, req.user.instituteName,
      `Document restored to version ${version}`,
      { documentId, version, restoredBy: req.user.userId }
    );

    const docResponse = restored.toObject ? restored.toObject() : restored;
    delete docResponse.fileData;

    return res.json({
      success: true,
      message: `Document restored to version ${version}`,
      data:    docResponse,
    });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/documents/:documentId/archive ───────────────────────────────────
// Initiate archival of a document.

router.post("/:documentId/archive", authenticateToken, async (req, res) => {
  try {
    const allowedRoles = ["super_admin", "university_admin", "institute_admin", "admin"];
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: "Insufficient permissions to archive documents" });
    }

    const { reason = "Manual archival" } = req.body;
    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      role:          req.user.role,
      instituteName: req.user.instituteName || "",
    };

    const pkg = await ArchivalEngine.archiveDocument(
      req.params.documentId, "SourceDocument", actor, reason, { archivalType: "MANUAL" }
    );

    return res.json({
      success:  true,
      message:  "Document archived successfully",
      packageId: pkg.packageId,
      sealedAt:  pkg.sealedAt,
    });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    if (err.statusCode === 409) return res.status(409).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/documents/:documentId/verify-integrity ─────────────────────────
// On-demand integrity verification (SHA-256 checksum + metadata checks).

router.post("/:documentId/verify-integrity", authenticateToken, async (req, res) => {
  try {
    const actor = {
      userId:        req.user.userId,
      username:      req.user.username || "",
      instituteName: req.user.instituteName || "",
    };

    const report = await IntegrityVerification.verifyDocument(req.params.documentId, actor);

    return res.json({ success: true, data: report });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/documents/:documentId/export-history ────────────────────────────
// List all exports of a specific document.

router.get("/:documentId/export-history", authenticateToken, async (req, res) => {
  try {
    const doc = await SourceDocument.findOne({
      $or: [{ documentId: req.params.documentId }, { _id: req.params.documentId }],
      instituteName: req.user.instituteName || "",
    })
      .select("exportHistory relationships.linkedExports documentId originalName")
      .lean();

    if (!doc) return res.status(404).json({ error: "Document not found" });

    // Also fetch ExportRecord details for full context
    const exportIds = doc.exportHistory?.map(e => e.exportId) || [];
    const exportRecords = exportIds.length > 0
      ? await ExportRecord_.find({ exportId: { $in: exportIds } })
          .select("-fileKey -downloadToken")
          .lean()
      : [];

    return res.json({
      success: true,
      data: {
        documentId:    doc.documentId,
        originalName:  doc.originalName,
        exportHistory: doc.exportHistory || [],
        exportRecords,
        totalExports:  (doc.exportHistory || []).length,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /api/documents/governance/validate-name ───────────────────────────────
// Validate a document name against a governance policy naming standard.
// Query: ?name=...&category=...

router.get("/governance/validate-name", authenticateToken, async (req, res) => {
  try {
    const { name, category = "General" } = req.query;
    if (!name) return res.status(400).json({ error: "name query parameter is required" });

    const policy = await GovernancePolicy.findOne({
      instituteId:      req.user.instituteName || "",
      documentCategory: category,
    });

    if (!policy) return res.json({ success: true, compliant: true, message: "No policy found for category" });

    const result = policy.validateName(name);
    return res.json({ success: true, ...result, category, enforcementMode: policy.namingStandard?.enforcementMode });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;

