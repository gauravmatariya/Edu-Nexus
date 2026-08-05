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
 * DELETE /api/bundles/bin/:binId             — permanently purge from Bin
 */

const express    = require("express");
const router     = express.Router();
const mongoose   = require("mongoose");
const Bundle     = require("../models/Bundle");
const { Module } = require("../models/Module");
const CollectionBin = require("../models/CollectionBin");
const { authenticateToken } = require("../middleware/auth");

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
// GET / — List all active bundles for the user's institute or their own bundles
// ─────────────────────────────────────────────────────────────────────────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const { role, instituteName } = req.user;
    const currentUserId = getUploadedByUserId(req);

    let query = {};
    if (role === "super_admin" || role === "admin") {
      query = {};
    } else if (role === "institute_admin" || instituteName) {
      query = { instituteName: instituteName || "" };
    } else {
      query = { createdByUserId: currentUserId };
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

    // 3. Build CollectionBin snapshot ─────────────────────────────────────────
    const moduleSnapshots = childModules.map(m => ({
      moduleId:         m.moduleId,
      immutableCollId:  m.immutableCollId || bundle.immutableCollId || null,
      name:             m.name,
      icon:             m.icon || "📋",
      sheetSection:     m.sheetSection || m.name,
      fields:           m.fields || [],
      role_access:      m.role_access || ["faculty", "student"],
      instituteName:    m.instituteName || "",
      category:         m.category || "unknown",
      semanticTags:     m.semanticTags || [],
      hasTemplate:      m.hasTemplate || false,
      templateVersion:  m.templateVersion || 0,
      bundleId:         bundleId,
      version:          m.version || 1,
      sourceDocumentId: m.sourceDocumentId || null,
      aiConfidence:     m.aiConfidence || 100,
      qualityScore:     m.qualityScore || 100,
      createdAt:        m.createdAt || null,
    }));

    const moduleIds        = childModules.map(m => m.moduleId);
    const sourceDocumentIds= [...new Set(childModules.map(m => m.sourceDocumentId).filter(Boolean))];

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
        moduleSnapshots,
        moduleIds,
        sourceDocumentIds,
        deletedAt:         new Date(),
        deletedBy:         getUploadedByUserId(req),
        status:            "SOFT_DELETED",
      }],
      { session }
    );

    // 4. Hard-delete all child modules (and their dependents) ─────────────────
    if (moduleIds.length > 0) {
      // Delete template memory for these modules
      try {
        const ModuleTemplate = require("../models/ModuleTemplate");
        await ModuleTemplate.deleteMany({ moduleId: { $in: moduleIds } }).session(session);
      } catch (_) { /* ModuleTemplate may not exist in all environments */ }

      // Delete assigned modules
      try {
        const AssignedModule = require("../models/AssignedModule");
        await AssignedModule.deleteMany({ moduleId: { $in: moduleIds } }).session(session);
      } catch (_) {}

      // Hard-delete the Module documents themselves
      await Module.deleteMany({ bundleId: bundleId }).session(session);
    }

    // 5. Hard-delete the Bundle ───────────────────────────────────────────────
    await Bundle.findByIdAndDelete(bundleId).session(session);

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

    // Create a fresh Bundle (new _id, new immutableCollId — the restored version gets a new identity)
    const newImmutableCollId = Bundle.generateImmutableCollId();
    const [newBundle] = await Bundle.create(
      [{
        name:            binEntry.name,
        icon:            binEntry.icon || "📁",
        subtitle:        binEntry.subtitle || "",
        accentGrad:      binEntry.accentGrad || "linear-gradient(135deg, #10b981, #06b6d4)",
        accentColor:     binEntry.accentColor || "#10b981",
        createdByUserId: getUploadedByUserId(req),
        instituteName:   binEntry.instituteName,
        immutableCollId: newImmutableCollId,
      }],
      { session }
    );

    // Re-create module documents from snapshots
    const restoredModuleIds = [];
    for (const snap of binEntry.moduleSnapshots) {
      // Ensure the moduleId is still unique — append suffix if collision exists
      let moduleId = snap.moduleId;
      const collision = await Module.exists({ moduleId }).session(session);
      if (collision) {
        moduleId = `${moduleId}_r${Date.now().toString(36).slice(-4)}`;
      }

      await Module.create(
        [{
          moduleId,
          name:            snap.name,
          icon:            snap.icon || "📋",
          sheetSection:    snap.sheetSection || snap.name,
          fields:          snap.fields || [],
          isDefault:       false,
          role_access:     snap.role_access || ["faculty", "student"],
          instituteName:   snap.instituteName || binEntry.instituteName,
          category:        snap.category || "unknown",
          semanticTags:    snap.semanticTags || [],
          hasTemplate:     false, // Template binary was not preserved in Bin
          templateVersion: 0,
          bundleId:        newBundle._id.toString(),
          immutableCollId: newImmutableCollId,
          version:         (snap.version || 1) + 1,
          sourceDocumentId:snap.sourceDocumentId || null,
          aiConfidence:    snap.aiConfidence || 100,
          qualityScore:    snap.qualityScore || 100,
          lifecycleStatus: "Active",
        }],
        { session }
      );
      restoredModuleIds.push(moduleId);
    }

    // Mark Bin entry as restored
    binEntry.status      = "RESTORED";
    binEntry.restoredAt  = new Date();
    binEntry.restoredBy  = getUploadedByUserId(req);
    await binEntry.save({ session });

    await session.commitTransaction();

    invalidateBundleCaches();

    res.json({
      success:          true,
      message:          `Collection "${binEntry.name}" restored successfully.`,
      bundleId:         newBundle._id.toString(),
      immutableCollId:  newImmutableCollId,
      modulesRestored:  restoredModuleIds.length,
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
  try {
    const { binId } = req.params;
    const deleteRecords = req.query.deleteRecords === "true";

    const binEntry = await CollectionBin.findOne({ binId });
    if (!binEntry) {
      return res.status(404).json({ error: "Bin entry not found." });
    }

    // Optional: also purge Activity Records for these modules
    if (deleteRecords && binEntry.moduleIds.length > 0) {
      try {
        const ActivityRecord = require("../models/ActivityRecord");
        await ActivityRecord.deleteMany({ moduleId: { $in: binEntry.moduleIds } });
      } catch (_) {}
    }

    // Mark as permanently deleted (keep the record for audit purposes)
    binEntry.status               = "PERMANENTLY_DELETED";
    binEntry.permanentlyDeletedAt = new Date();
    binEntry.permanentlyDeletedBy = getUploadedByUserId(req);
    // Clear heavy snapshot data to reclaim storage
    binEntry.moduleSnapshots = [];
    await binEntry.save();

    res.json({
      success: true,
      message: `Collection "${binEntry.name}" permanently deleted.`,
      binId,
      recordsDeleted: deleteRecords ? binEntry.moduleIds.length : 0,
    });
  } catch (err) {
    console.error("[Bundles/Bin] Permanent delete error:", err);
    res.status(500).json({ error: "Failed to permanently delete: " + err.message });
  }
});

module.exports = router;
