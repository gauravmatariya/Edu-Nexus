/**
 * routes/bundles.js — Bundle (Collection) CRUD + Recycle Bin endpoints.
 *
 * GET    /api/bundles            — list active bundles for institute
 * POST   /api/bundles            — create bundle
 * PUT    /api/bundles/:id        — update bundle name / set default
 * DELETE /api/bundles/:id        — ATOMIC delete: bundle + all child modules → Recycle Bin
 *
 * GET    /api/bundles/bin        — list Recycle Bin entries (status=SOFT_DELETED) for institute
 * POST   /api/bundles/bin/:binId/restore     — restore a collection from the Bin
 * GET    /api/bundles/bin/:binId/modules     — list individual forms in a soft-deleted bin entry
 * POST   /api/bundles/bin/:binId/modules/:moduleId/restore — restore a single form from bin
 * DELETE /api/bundles/bin/:binId             — permanently purge from Bin
 * POST   /api/bundles/bin/admin/trigger-purge — manually trigger the smart auto-purge (admin only)
 */

const express    = require("express");
const router     = express.Router();
const mongoose   = require("mongoose");
const Bundle     = require("../models/Bundle");
const { Module } = require("../models/Module");
const CollectionBin = require("../models/CollectionBin");
const { authenticateToken } = require("../middleware/auth");
const sseEmitter = require("../services/sseEmitter");
const knowledge  = require("../services/knowledge");
const multer     = require("multer");
const { aggregateAndInject } = require("../services/excelAggregator");

const upload = multer({ storage: multer.memoryStorage() });

const getUploadedByUserId = (req) => {
  return (req.user?.userId || req.user?._id || "").toString();
};

// ── Helper: invalidate module/record caches if cache is available ─────────────
function invalidateBundleCaches() {
  try {
    const cache = require("../config/cache");
    if (cache && typeof cache.invalidatePrefix === "function") {
      cache.invalidatePrefix("modules_");
      cache.invalidatePrefix("records_");
    }
  } catch (_) {}
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /:bundleId/export-full — 1:1 Strict Template Injection Export
// ─────────────────────────────────────────────────────────────────────────────
router.post("/:bundleId/export-full", authenticateToken, upload.single("document"), async (req, res) => {
  try {
    const { bundleId } = req.params;
    const { instituteName } = req.user;
    
    if (!req.file) {
      return res.status(400).json({ error: "No template file provided." });
    }

    const modifiedBuffer = await aggregateAndInject(bundleId, instituteName, req.file.buffer);

    res.setHeader("Content-Disposition", `attachment; filename="Bundle_Export_${bundleId}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.send(modifiedBuffer);
  } catch (error) {
    console.error("Bundle Export Error:", error);
    res.status(500).json({ error: error.message || "Failed to export bundle." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET / — List all active bundles for the user's institute or their own bundles
// ─────────────────────────────────────────────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { role, instituteName } = req.user;
    const currentUserId = getUploadedByUserId(req);

    let query = { inRecycleBin: { $ne: true } };
    if (role === "super_admin" || role === "admin") {
      // base query handles recycle bin isolation
    } else if (role === "institute_admin" || instituteName) {
      query.instituteName = instituteName || "";
    } else {
      query.createdByUserId = currentUserId;
    }

    const bundles = await Bundle.find(query).sort({ createdAt: -1 }).lean();

    const mappedBundles = bundles.map(b => ({
      id:         b._id.toString(),
      name:       b.name,
      icon:       b.icon,
      subtitle:   b.subtitle,
      accentGrad: b.accentGrad,
      accentColor:b.accentColor,
      isDefault:  b.isDefault,
      immutableCollId: b.immutableCollId || null,
      updatedAt:  new Date(b.updatedAt).getTime(),
    }));

    res.json(mappedBundles);
  } catch (err) {
    console.error("[Bundles] List error:", err);
    res.status(500).json({ error: "Failed to fetch bundles." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST / — Create a new bundle
// ─────────────────────────────────────────────────────────────────────────────
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { name, icon, subtitle, accentGrad, accentColor } = req.body;

    if (!name) {
      return res.status(400).json({ error: "Bundle name is required." });
    }

    // Stamp the permanent immutable collection ID on creation
    const immutableCollId = Bundle.generateImmutableCollId();

    const newBundle = new Bundle({
      name,
      icon:            icon       || "📁",
      subtitle:        subtitle   || "",
      accentGrad:      accentGrad || "linear-gradient(135deg, #10b981, #06b6d4)",
      accentColor:     accentColor|| "#10b981",
      createdByUserId: getUploadedByUserId(req),
      instituteName:   req.user.instituteName || "",
      immutableCollId,
    });

    await newBundle.save();

    // Broadcast to all SSE clients so Data Manager refreshes immediately
    setImmediate(() => {
      sseEmitter.emit("bundle_created", {
        bundleId:      newBundle._id.toString(),
        bundleName:    newBundle.name,
        instituteName: newBundle.instituteName || "",
        timestamp:     new Date().toISOString(),
      });
    });

    res.status(201).json({
      id:          newBundle._id.toString(),
      name:        newBundle.name,
      icon:        newBundle.icon,
      subtitle:    newBundle.subtitle,
      accentGrad:  newBundle.accentGrad,
      accentColor: newBundle.accentColor,
      isDefault:   newBundle.isDefault,
      immutableCollId: newBundle.immutableCollId,
      updatedAt:   new Date(newBundle.updatedAt).getTime(),
    });
  } catch (err) {
    console.error("[Bundles] Create error:", err);
    res.status(500).json({ error: "Failed to create bundle." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /:id — Update a bundle
// ─────────────────────────────────────────────────────────────────────────────
router.put("/:id", authenticateToken, async (req, res) => {
  try {
    const { name, isDefault } = req.body;
    const bundleId = req.params.id;

    if (!mongoose.Types.ObjectId.isValid(bundleId)) {
      return res.status(400).json({ error: "Invalid bundle ID." });
    }

    // If setting as default, unset others for this user/institute
    if (isDefault) {
      const currentUserId = getUploadedByUserId(req);
      const query = req.user.instituteName
        ? { instituteName: req.user.instituteName }
        : { createdByUserId: currentUserId };

      await Bundle.updateMany(query, { isDefault: false });
    }

    const updateData = {};
    if (name      !== undefined) updateData.name      = name;
    if (isDefault !== undefined) updateData.isDefault = isDefault;

    const updated = await Bundle.findByIdAndUpdate(
      bundleId,
      { $set: updateData },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: "Bundle not found." });
    }

    // Broadcast to SSE clients
    setImmediate(() => {
      sseEmitter.emit("bundle_updated", {
        bundleId:      updated._id.toString(),
        bundleName:    updated.name,
        instituteName: updated.instituteName || "",
        timestamp:     new Date().toISOString(),
      });
    });

    res.json({
      id:        updated._id.toString(),
      name:      updated.name,
      isDefault: updated.isDefault,
      updatedAt: new Date(updated.updatedAt).getTime(),
    });
  } catch (err) {
    console.error("[Bundles] Update error:", err);
    res.status(500).json({ error: "Failed to update bundle." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /:id — ATOMIC delete: moves bundle + all child modules → Recycle Bin
//
// Previous behavior: deleted Bundle, just $unset bundleId on modules → orphans.
// New behavior:
//   1. Find bundle + all child modules.
//   2. Create a CollectionBin snapshot (immutable record of the deletion).
//   3. Hard-delete all child modules (+ their templates, assignments).
//   4. Hard-delete the Bundle document.
//   5. Update SourceDocument.linkedModules to remove deleted module IDs.
//   6. Invalidate caches.
//
// Result: Zero orphaned modules. "Other Modules" bucket stays clean.
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/:id", authenticateToken, async (req, res) => {
  // Ensure the CollectionBin collection exists before starting a transaction
  // This prevents 'Cannot create namespace in multi-document transaction' errors in some MongoDB setups
  await CollectionBin.createCollection().catch(() => {});
  
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bundleId = req.params.id;

    if (!mongoose.Types.ObjectId.isValid(bundleId)) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ error: "Invalid bundle ID." });
    }

    // 1. Load the bundle
    const bundle = await Bundle.findById(bundleId).session(session);
    if (!bundle) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: "Bundle not found." });
    }

    // 2. Load all child modules belonging to this bundle
    const childModules = await Module.find({ bundleId: bundleId }).session(session).lean();
    const moduleIds = childModules.map(m => m.moduleId);
    const sourceDocumentIds = [...new Set(childModules.map(m => m.sourceDocumentId).filter(Boolean))];

    // 3. Count dependencies for the UI
    const ActivityRecord = require("../models/ActivityRecord");
    const recordCount = await ActivityRecord.countDocuments({ moduleId: { $in: moduleIds } }).session(session);

    let templateCount = 0;
    try {
      const ModuleTemplate = require("../models/ModuleTemplate");
      templateCount = await ModuleTemplate.countDocuments({ moduleId: { $in: moduleIds } }).session(session);
    } catch (_) {}

    let assignmentCount = 0;
    try {
      const AssignedModule = require("../models/AssignedModule");
      assignmentCount = await AssignedModule.countDocuments({ moduleId: { $in: moduleIds } }).session(session);
    } catch (_) {}

    // 4. Create CollectionBin orchestrator entry
    const [binEntry] = await CollectionBin.create(
      [{
        originalBundleId:  bundleId,
        immutableCollId:   bundle.immutableCollId || null,
        name:              bundle.name,
        icon:              bundle.icon || "📁",
        subtitle:          bundle.subtitle || "",
        accentGrad:        bundle.accentGrad || "",
        accentColor:       bundle.accentColor || "",
        instituteName:     bundle.instituteName || req.user.instituteName || "",
        moduleCount:       moduleIds.length,
        recordCount:       recordCount,
        templateCount:     templateCount,
        assignmentCount:   assignmentCount,
        moduleIds,
        sourceDocumentIds,
        deletedAt:         new Date(),
        deletedBy:         getUploadedByUserId(req),
        // Auto-purge eligibility: 15 days from deletion
        expiresAt:         new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
        status:            "SOFT_DELETED",
      }],
      { session }
    );

    const binId = binEntry.binId;
    const softDeleteUpdate = { inRecycleBin: true, binId: binId };

    // 5. Relational Soft-Delete all dependencies
    await Bundle.findByIdAndUpdate(bundleId, softDeleteUpdate).session(session);
    
    if (moduleIds.length > 0) {
      await Module.updateMany({ bundleId: bundleId }, softDeleteUpdate).session(session);
      await ActivityRecord.updateMany({ moduleId: { $in: moduleIds } }, softDeleteUpdate).session(session);
      
      try {
        const ModuleTemplate = require("../models/ModuleTemplate");
        await ModuleTemplate.updateMany({ moduleId: { $in: moduleIds } }, softDeleteUpdate).session(session);
      } catch (_) {}
      
      try {
        const AssignedModule = require("../models/AssignedModule");
        await AssignedModule.updateMany({ moduleId: { $in: moduleIds } }, softDeleteUpdate).session(session);
      } catch (_) {}
    }

    // 6. Remove deleted moduleIds from SourceDocument.linkedModules ───────────
    if (sourceDocumentIds.length > 0 && moduleIds.length > 0) {
      const SourceDocument = require("../models/SourceDocument");
      await SourceDocument.updateMany(
        { documentId: { $in: sourceDocumentIds } },
        { $pull: { linkedModules: { $in: moduleIds } } }
      ).session(session);
    }

    await session.commitTransaction();

    // 7. Invalidate caches (best-effort, non-blocking) ────────────────────────
    invalidateBundleCaches();

    // 8. Broadcast deletion to all SSE clients (non-blocking) ─────────────────
    setImmediate(() => {
      sseEmitter.emit("bundle_deleted", {
        bundleId:      bundleId,
        bundleName:    bundle.name,
        instituteName: bundle.instituteName || req.user.instituteName || "",
        modulesDeleted: moduleIds.length,
        timestamp:     new Date().toISOString(),
      });
    });

    // 9. Archive KnowledgeRecords for all deleted modules (non-blocking) ───────
    // This marks active knowledge from these modules as "archived" (BIN historical memory).
    // The AI Auto-Fill engine will still be able to retrieve this data at lower confidence.
    if (moduleIds.length > 0) {
      const instituteName = bundle.instituteName || req.user.instituteName || "";
      const actorUserId = getUploadedByUserId(req);
      const actorUsername = req.user?.username || actorUserId;
      setImmediate(async () => {
        for (const mid of moduleIds) {
          try {
            await knowledge.archiveRecord({
              recordId:      mid,
              userId:        actorUserId,
              instituteId:   instituteName,
              username:      actorUsername,
              moduleId:      mid,
              archiveSource: "bin",
            }, req);
          } catch (kErr) {
            console.error(`[Bundles] Knowledge archive error for module ${mid}:`, kErr.message);
          }
        }
      });
    }

    res.json({
      success:        true,
      message:        "Collection moved to Recycle Bin.",
      binId:          binEntry.binId,
      modulesDeleted: moduleIds.length,
    });
  } catch (err) {
    await session.abortTransaction();
    console.error("[Bundles] Atomic delete error:", err);
    res.status(500).json({ error: "Failed to delete collection: " + err.message });
  } finally {
    session.endSession();
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// RECYCLE BIN ENDPOINTS
// ═══════════════════════════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────────────────────────
// GET /bin — List soft-deleted collections for the institute
// ─────────────────────────────────────────────────────────────────────────────
router.get("/bin", authenticateToken, async (req, res) => {
  try {
    const { role, instituteName } = req.user;

    const query = { status: "SOFT_DELETED" };
    if (role !== "super_admin") {
      query.instituteName = instituteName || "";
    }

    const binEntries = await CollectionBin.find(query)
      .sort({ deletedAt: -1 })
      .select("-moduleSnapshots.fields") // Omit heavy field arrays from the list view
      .lean();

    res.json({
      success: true,
      data:    binEntries,
      count:   binEntries.length,
    });
  } catch (err) {
    console.error("[Bundles/Bin] List error:", err);
    res.status(500).json({ error: "Failed to fetch Recycle Bin." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /bin/:binId/restore — Restore a collection from the Recycle Bin
//
// Restoration:
//   1. Find the CollectionBin entry (must be SOFT_DELETED).
//   2. Create a new Bundle with the same name + a new immutableCollId.
//   3. Re-create all module snapshots as live Module documents.
//   4. Mark the BinEntry as RESTORED.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/bin/:binId/restore", authenticateToken, async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { binId } = req.params;
    const binEntry = await CollectionBin.findOne({ binId, status: "SOFT_DELETED" }).session(session);

    if (!binEntry) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: "Bin entry not found or already restored/purged." });
    }

    // 1. Relational Soft-Restore
    const restoreUpdate = { inRecycleBin: false, binId: null };
    
    await Bundle.findByIdAndUpdate(binEntry.originalBundleId, restoreUpdate).session(session);
    
    if (binEntry.moduleIds && binEntry.moduleIds.length > 0) {
      await Module.updateMany({ binId: binId }, restoreUpdate).session(session);
      
      const ActivityRecord = require("../models/ActivityRecord");
      await ActivityRecord.updateMany({ binId: binId }, restoreUpdate).session(session);
      
      try {
        const ModuleTemplate = require("../models/ModuleTemplate");
        await ModuleTemplate.updateMany({ binId: binId }, restoreUpdate).session(session);
      } catch (_) {}
      
      try {
        const AssignedModule = require("../models/AssignedModule");
        await AssignedModule.updateMany({ binId: binId }, restoreUpdate).session(session);
      } catch (_) {}
      
      // 2. Restore SourceDocument linkages
      if (binEntry.sourceDocumentIds && binEntry.sourceDocumentIds.length > 0) {
        const SourceDocument = require("../models/SourceDocument");
        await SourceDocument.updateMany(
          { documentId: { $in: binEntry.sourceDocumentIds } },
          { $addToSet: { linkedModules: { $each: binEntry.moduleIds } } }
        ).session(session);
      }
    }

    // Mark Bin entry as restored
    binEntry.status      = "RESTORED";
    binEntry.restoredAt  = new Date();
    binEntry.restoredBy  = getUploadedByUserId(req);
    await binEntry.save({ session });

    await session.commitTransaction();

    // ── Reactivate KnowledgeRecords archived when this BIN was created ─────
    // (Non-blocking — runs after the transaction completes)
    setImmediate(async () => {
      try {
        const KnowledgeRecord = require("../models/KnowledgeRecord");
        await KnowledgeRecord.updateMany(
          {
            status: "archived",
            archiveSource: "bin",
            // Match by moduleId (collection modules) or the direct binId tag on records
            $or: [
              { moduleId: { $in: binEntry.moduleIds || [] } },
            ],
          },
          { $set: { status: "active", archiveSource: "manual" } }
        );
      } catch (e) {
        // Non-fatal — knowledge reactivation failure does not block restore
        console.warn("[Bundles/Restore] Knowledge reactivation failed (non-fatal):", e.message);
      }
    });

    invalidateBundleCaches();

    setImmediate(() => {
      sseEmitter.emit("bundle_created", {
        bundleId:      binEntry.originalBundleId,
        bundleName:    binEntry.name,
        instituteName: binEntry.instituteName || "",
        restored:      true,
        timestamp:     new Date().toISOString(),
      });
    });

    res.json({
      success:          true,
      message:          `Collection "${binEntry.name}" restored successfully.`,
      bundleId:         binEntry.originalBundleId,
      immutableCollId:  binEntry.immutableCollId,
      modulesRestored:  binEntry.moduleIds ? binEntry.moduleIds.length : 0,
    });
  } catch (err) {
    await session.abortTransaction();
    console.error("[Bundles/Bin] Restore error:", err);
    res.status(500).json({ error: "Failed to restore collection: " + err.message });
  } finally {
    session.endSession();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /bin/:binId — Permanently purge from Recycle Bin
//
// This is irreversible. Optionally also deletes associated ActivityRecords.
// Query param: ?deleteRecords=true  (default: false — records are kept)
// ─────────────────────────────────────────────────────────────────────────────
router.delete("/bin/:binId", authenticateToken, async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { binId } = req.params;

    const binEntry = await CollectionBin.findOne({ binId }).session(session);
    if (!binEntry) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: "Bin entry not found." });
    }

    // 1. Hard purge all relational dependencies tied to this binId
    await Bundle.findByIdAndDelete(binEntry.originalBundleId).session(session);
    await Module.deleteMany({ binId: binId }).session(session);
    
    const ActivityRecord = require("../models/ActivityRecord");
    await ActivityRecord.deleteMany({ binId: binId }).session(session);

    try {
      const ModuleTemplate = require("../models/ModuleTemplate");
      await ModuleTemplate.deleteMany({ binId: binId }).session(session);
    } catch (_) {}

    try {
      const AssignedModule = require("../models/AssignedModule");
      await AssignedModule.deleteMany({ binId: binId }).session(session);
    } catch (_) {}

    // 2. Mark as permanently deleted (keep the record for audit purposes)
    binEntry.status               = "PERMANENTLY_DELETED";
    binEntry.permanentlyDeletedAt = new Date();
    binEntry.permanentlyDeletedBy = getUploadedByUserId(req);
    await binEntry.save({ session });

    await session.commitTransaction();

    res.json({
      success: true,
      message: `Collection "${binEntry.name}" permanently deleted.`,
      binId,
    });
  } catch (err) {
    await session.abortTransaction();
    console.error("[Bundles/Bin] Permanent delete error:", err);
    res.status(500).json({ error: "Failed to permanently delete: " + err.message });
  } finally {
    session.endSession();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /bin/:binId/modules — List forms (modules) inside a soft-deleted bundle
// ─────────────────────────────────────────────────────────────────────────────
router.get("/bin/:binId/modules", authenticateToken, async (req, res) => {
  try {
    const { binId } = req.params;
    const { role, instituteName } = req.user;

    const binEntry = await CollectionBin.findOne({ binId, status: "SOFT_DELETED" }).lean();
    if (!binEntry) {
      return res.status(404).json({ error: "Bin entry not found or not in soft-deleted state." });
    }

    // Institute isolation check
    if (role !== "super_admin" && binEntry.instituteName !== instituteName) {
      return res.status(403).json({ error: "Access denied." });
    }

    // Fetch the soft-deleted modules belonging to this binId
    const modules = await Module.find({ binId: binId }).lean();

    res.json({
      success: true,
      binId,
      bundleName: binEntry.name,
      data: modules.map(m => ({
        _id:        m._id,
        moduleId:   m.moduleId,
        name:       m.name,
        icon:       m.icon || "📋",
        fields:     (m.fields || []).length,
        isDefault:  m.isDefault || false,
        deletedAt:  binEntry.deletedAt,
      })),
      count: modules.length,
    });
  } catch (err) {
    console.error("[Bundles/Bin] List modules error:", err);
    res.status(500).json({ error: "Failed to fetch modules from bin: " + err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /bin/:binId/modules/:moduleId/restore — Restore a SINGLE form from bin
//
// Behaviour:
//   1. Find the module in the Bin by moduleId (not _id).
//   2. Restore it to the default active bundle for this institute.
//      (If no default bundle exists, reassign to the original bundle if it's active;
//       otherwise to the first active bundle; otherwise we cannot restore.)
//   3. Clear its inRecycleBin / binId flags.
//   4. If this was the LAST module in the BinEntry, mark the BinEntry as RESTORED.
//      Otherwise leave it as SOFT_DELETED so the remaining modules are still in Bin.
// ─────────────────────────────────────────────────────────────────────────────
router.post("/bin/:binId/modules/:moduleId/restore", authenticateToken, async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { binId, moduleId } = req.params;
    const { role, instituteName } = req.user;

    const binEntry = await CollectionBin.findOne({ binId, status: "SOFT_DELETED" }).session(session);
    if (!binEntry) {
      await session.abortTransaction(); session.endSession();
      return res.status(404).json({ error: "Bin entry not found or not in soft-deleted state." });
    }

    // Institute isolation check
    if (role !== "super_admin" && binEntry.instituteName !== instituteName) {
      await session.abortTransaction(); session.endSession();
      return res.status(403).json({ error: "Access denied." });
    }

    // Find the specific module inside this bin entry
    const mod = await Module.findOne({ moduleId, binId }).session(session);
    if (!mod) {
      await session.abortTransaction(); session.endSession();
      return res.status(404).json({ error: "Module not found in this bin entry." });
    }

    // Find a target active bundle to restore into.
    // Priority: 1) original bundle (if still active), 2) default bundle, 3) any active bundle
    const instFilter = role !== "super_admin"
      ? { instituteName: instituteName || binEntry.instituteName }
      : {};

    let targetBundle = await Bundle.findOne({
      _id: binEntry.originalBundleId,
      inRecycleBin: { $ne: true },
      ...instFilter,
    }).session(session);

    if (!targetBundle) {
      targetBundle = await Bundle.findOne({
        isDefault: true,
        inRecycleBin: { $ne: true },
        ...instFilter,
      }).session(session);
    }

    if (!targetBundle) {
      targetBundle = await Bundle.findOne({
        inRecycleBin: { $ne: true },
        ...instFilter,
      }).session(session);
    }

    if (!targetBundle) {
      await session.abortTransaction(); session.endSession();
      return res.status(400).json({
        error: "No active collection found to restore the form into. Please create a collection first.",
      });
    }

    // Restore the module: clear bin flags, point to target bundle
    await Module.findByIdAndUpdate(mod._id, {
      inRecycleBin: false,
      binId:        null,
      bundleId:     targetBundle._id.toString(),
      immutableCollId: targetBundle.immutableCollId || mod.immutableCollId,
    }).session(session);

    // Also restore associated ActivityRecords for this module
    const ActivityRecord = require("../models/ActivityRecord");
    await ActivityRecord.updateMany(
      { moduleId: mod.moduleId, binId },
      { inRecycleBin: false, binId: null }
    ).session(session);

    // Remove this moduleId from the binEntry's moduleIds array
    binEntry.moduleIds = (binEntry.moduleIds || []).filter(id => id !== moduleId);
    binEntry.moduleCount = Math.max(0, (binEntry.moduleCount || 1) - 1);

    // If no modules remain in this bin entry, mark the whole entry as RESTORED
    if (binEntry.moduleIds.length === 0) {
      binEntry.status     = "RESTORED";
      binEntry.restoredAt = new Date();
      binEntry.restoredBy = getUploadedByUserId(req);
    }

    await binEntry.save({ session });
    await session.commitTransaction();

    invalidateBundleCaches();

    res.json({
      success:         true,
      message:         `Form "${mod.name}" restored into "${targetBundle.name}".`,
      moduleId:        mod.moduleId,
      restoredToBundle: { id: targetBundle._id.toString(), name: targetBundle.name },
      binEntryStatus:  binEntry.status,
    });
  } catch (err) {
    await session.abortTransaction();
    console.error("[Bundles/Bin] Single module restore error:", err);
    res.status(500).json({ error: "Failed to restore form: " + err.message });
  } finally {
    session.endSession();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /bin/admin/trigger-purge — Manually trigger the Smart Bin Auto-Purge
// (Super admin / institute admin only — for testing without waiting for cron)
// ─────────────────────────────────────────────────────────────────────────────
router.post("/bin/admin/trigger-purge", authenticateToken, async (req, res) => {
  const { role } = req.user;
  if (role !== "super_admin" && role !== "institute_admin") {
    return res.status(403).json({ error: "Access denied. Admin only." });
  }

  try {
    const { runBinAutoPurge } = require("../services/binAutoPurge");
    // Run in background — don't block the HTTP response
    setImmediate(() => {
      runBinAutoPurge().catch(err => {
        console.error("[Bundles/Admin] Manual purge trigger error:", err.message);
      });
    });

    res.json({
      success: true,
      message: "Smart Bin Auto-Purge has been triggered. It will run in the background. Check server logs for progress.",
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to trigger purge: " + err.message });
  }
});

module.exports = router;

