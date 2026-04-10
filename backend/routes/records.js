const express = require("express");
const router = express.Router();
const ActivityRecord = require("../models/ActivityRecord");
const { authenticateToken } = require("../middleware/auth");
const NodeCache = require("node-cache");
const cache = new NodeCache({ stdTTL: 60 }); // 60 seconds TTL

// ---------------------------------------------------------------------------
// GET /records — Fetch all ActivityRecords for the user
// ---------------------------------------------------------------------------
router.get("/", authenticateToken, async (req, res) => {
  try {
    console.log("Logged user:", req.user.userId);
    let filter = { userId: req.user.userId };
    if (req.query.moduleName) {
      filter.moduleName = req.query.moduleName;
    }
    
    // Check Cache
    const cacheKey = `${req.user.userId}_${req.query.moduleName || "all_records"}`;
    const cachedData = cache.get(cacheKey);
    if (cachedData) {
      return res.json(cachedData);
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10000;
    const skip = (page - 1) * limit;

    const records = await ActivityRecord.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    cache.set(cacheKey, records);
    res.json(records);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch records: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /records — Create a new record
// ---------------------------------------------------------------------------
router.post("/", authenticateToken, async (req, res) => {
  try {
    // Accept formFields from frontend. If fields is sent (for compatibility), use it.
    const { moduleName, sheetSection, formFields, fields } = req.body;
    const finalFields = formFields || fields;
    const finalSheetSection = sheetSection || moduleName;

    console.log("Logged user:", req.user.userId, "| POST /records");
    console.log("POST /records payload:", { moduleName, sheetSection: finalSheetSection, finalFields });

    if (!moduleName) {
      return res.status(400).json({ error: "Missing required field: moduleName" });
    }
    if (!finalSheetSection) {
      return res.status(400).json({ error: "Missing required field: sheetSection" });
    }
    if (!finalFields) {
      return res.status(400).json({ error: "Missing required field: formFields" });
    }

    const newRecord = new ActivityRecord({
      moduleName,
      sheetSection: finalSheetSection,
      userId: req.user.userId,
      formFields: typeof finalFields === "string" ? JSON.parse(finalFields) : finalFields,
      owner: req.user.username || "Default",
    });
    await newRecord.save();
    
    cache.flushAll(); // Clear cache when new data is added
    res.json({ message: "Data saved successfully", record: newRecord });
  } catch (err) {
    res.status(500).json({ error: "Failed to save record: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// PUT /records/:id — Update an existing record
// ---------------------------------------------------------------------------
router.put("/:id", authenticateToken, async (req, res) => {
  try {
    console.log("Logged user:", req.user.userId, "| PUT /records/" + req.params.id);
    const { formFields, fields } = req.body;
    const finalFields = formFields || fields;

    if (!finalFields) {
      return res.status(400).json({ error: "Missing fields" });
    }

    const parsedFields = typeof finalFields === "string" ? JSON.parse(finalFields) : finalFields;
    const updated = await ActivityRecord.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      { $set: { formFields: parsedFields } },
      { new: true }
    );
    
    if (!updated) return res.status(404).json({ error: "Record not found or unauthorized" });
    
    cache.flushAll(); // clear cache
    res.json({ message: "Data updated successfully", record: updated });
  } catch (err) {
    res.status(500).json({ error: "Failed to update record: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /records/:id — Delete a record
// ---------------------------------------------------------------------------
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    console.log("Logged user:", req.user.userId, "| DELETE /records/" + req.params.id);
    const deleted = await ActivityRecord.findOneAndDelete({ _id: req.params.id, userId: req.user.userId });
    if (!deleted) return res.status(404).json({ error: "Record not found or unauthorized" });
    
    cache.flushAll(); // clear cache
    res.json({ message: "Data deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete record: " + err.message });
  }
});

module.exports = router;
