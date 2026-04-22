const express = require("express");
const router = express.Router();
const ActivityRecord = require("../models/ActivityRecord");
const { authenticateToken } = require("../middleware/auth");
const NodeCache = require("node-cache");

// TTL = 5s — short enough for real-time feel, still protects against burst reads.
// Exported so userData.js can flush it immediately after write/delete.
const cache = new NodeCache({ stdTTL: 5 });

// ---------------------------------------------------------------------------
// GET /records — Fetch all ActivityRecords for the logged-in user
// Filters by userUUID (UUID string from JWT), NOT by ObjectId
// ---------------------------------------------------------------------------
router.get("/", authenticateToken, async (req, res) => {
  try {
    const userUUID = req.user.userId;
    const role = req.user.role;
    let filter = {};
    if (role === "institute_admin") {
      filter.instituteName = req.user.instituteName;
    } else if (role !== "super_admin" && role !== "university_admin" && role !== "admin") {
      filter.userUUID = userUUID;
    }

    if (req.query.moduleName) filter.moduleName = req.query.moduleName;

    // Cache key
    const cacheKey = `${userUUID}_${role}_${req.query.moduleName || "all_records"}`;
    const cachedData = cache.get(cacheKey);
    if (cachedData) {
      console.log("Returning cached records for", userUUID);
      return res.json(cachedData);
    }

    const page  = parseInt(req.query.page)  || 1;
    const limit = parseInt(req.query.limit) || 10000;
    const skip  = (page - 1) * limit;

    const records = await ActivityRecord.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    console.log(`Found ${records.length} record(s) for userUUID=${userUUID}`);
    cache.set(cacheKey, records);
    res.json(records);
  } catch (err) {
    console.error("GET /records error:", err.message);
    res.status(500).json({ error: "Failed to fetch records: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /records — Create a new ActivityRecord
// ---------------------------------------------------------------------------
router.post("/", authenticateToken, async (req, res) => {
  try {
    const userUUID = req.user.userId;   // UUID string from JWT
    const { moduleName, sheetSection, formFields, fields } = req.body;
    const finalFields       = formFields || fields;
    const finalSheetSection = sheetSection || moduleName;

    console.log(`POST /records | userUUID=${userUUID} | module=${moduleName}`);

    if (!moduleName)        return res.status(400).json({ error: "Missing required field: moduleName" });
    if (!finalSheetSection) return res.status(400).json({ error: "Missing required field: sheetSection" });
    if (!finalFields)       return res.status(400).json({ error: "Missing required field: formFields" });

    // Upsert: one record per user per module (update if exists, create if not)
    const record = await ActivityRecord.findOneAndUpdate(
      { userUUID, moduleName },
      {
        $set: {
          sheetSection: finalSheetSection,
          formFields: typeof finalFields === "string" ? JSON.parse(finalFields) : finalFields,
          owner: req.user.username || "Default",
          userUUID,
        }
      },
      { upsert: true, new: true }
    );

    cache.flushAll();
    console.log(`✅ Record upserted: ${record._id} for userUUID=${userUUID}`);
    res.json({ message: "Data saved successfully", record });
  } catch (err) {
    console.error("POST /records error:", err.message);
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
    const userUUID = req.user.userId;
    console.log(`DELETE /records/${req.params.id} | userUUID=${userUUID}`);
    const deleted = await ActivityRecord.findOneAndDelete({ _id: req.params.id, userUUID });
    if (!deleted) return res.status(404).json({ error: "Record not found or unauthorized" });
    cache.flushAll();
    res.json({ message: "Data deleted successfully" });
  } catch (err) {
    console.error("DELETE /records error:", err.message);
    res.status(500).json({ error: "Failed to delete record: " + err.message });
  }
});

// Export both router AND cache so other modules can flush it on write/delete
module.exports = router;
module.exports.cache = cache;
