const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const Bundle = require("../models/Bundle");
const Module = require("../models/Module");
const { authenticateToken } = require("../middleware/auth");

const getUploadedByUserId = (req) => {
  return (req.user?.userId || req.user?._id || "").toString();
};

/**
 * GET / — List all bundles for the user's institute or their own bundles
 */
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
    
    // Map to frontend expected format: rename _id to id
    const mappedBundles = bundles.map(b => ({
      id: b._id.toString(),
      name: b.name,
      icon: b.icon,
      subtitle: b.subtitle,
      accentGrad: b.accentGrad,
      accentColor: b.accentColor,
      isDefault: b.isDefault,
      updatedAt: new Date(b.updatedAt).getTime(),
    }));

    res.json(mappedBundles);
  } catch (err) {
    console.error("[Bundles] List error:", err);
    res.status(500).json({ error: "Failed to fetch bundles." });
  }
});

/**
 * POST / — Create a new bundle
 */
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { name, icon, subtitle, accentGrad, accentColor } = req.body;
    
    if (!name) {
      return res.status(400).json({ error: "Bundle name is required." });
    }

    const newBundle = new Bundle({
      name,
      icon: icon || "📁",
      subtitle: subtitle || "",
      accentGrad: accentGrad || "linear-gradient(135deg, #10b981, #06b6d4)",
      accentColor: accentColor || "#10b981",
      createdByUserId: getUploadedByUserId(req),
      instituteName: req.user.instituteName || "",
    });

    await newBundle.save();

    res.status(201).json({
      id: newBundle._id.toString(),
      name: newBundle.name,
      icon: newBundle.icon,
      subtitle: newBundle.subtitle,
      accentGrad: newBundle.accentGrad,
      accentColor: newBundle.accentColor,
      isDefault: newBundle.isDefault,
      updatedAt: new Date(newBundle.updatedAt).getTime(),
    });
  } catch (err) {
    console.error("[Bundles] Create error:", err);
    res.status(500).json({ error: "Failed to create bundle." });
  }
});

/**
 * PUT /:id — Update a bundle
 */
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
    if (name !== undefined) updateData.name = name;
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
      id: updated._id.toString(),
      name: updated.name,
      isDefault: updated.isDefault,
      updatedAt: new Date(updated.updatedAt).getTime()
    });
  } catch (err) {
    console.error("[Bundles] Update error:", err);
    res.status(500).json({ error: "Failed to update bundle." });
  }
});

/**
 * DELETE /:id — Delete a bundle
 */
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const bundleId = req.params.id;

    if (!mongoose.Types.ObjectId.isValid(bundleId)) {
      return res.status(400).json({ error: "Invalid bundle ID." });
    }

    const deleted = await Bundle.findByIdAndDelete(bundleId);
    
    if (!deleted) {
      return res.status(404).json({ error: "Bundle not found." });
    }

    // Optional: Also remove the bundle reference from any modules
    await Module.updateMany(
      { bundleId: bundleId },
      { $unset: { bundleId: "" } }
    );

    res.json({ message: "Bundle deleted successfully." });
  } catch (err) {
    console.error("[Bundles] Delete error:", err);
    res.status(500).json({ error: "Failed to delete bundle." });
  }
});

module.exports = router;
