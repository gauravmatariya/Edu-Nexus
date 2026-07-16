/**
 * routes/students.js — Student record CRUD with marksheet file upload.
 *
 * POST   /student              — create student + upload marksheet
 * GET    /student              — list students (paginated, role-scoped)
 * GET    /student/:id          — get single student
 * PUT    /student/:id          — update student (with optional file replacement)
 * DELETE /student/:id          — delete student (admin only)
 * GET    /student/:id/marksheet — redirect to marksheet URL
 * GET    /export/excel         — export student list as Excel
 * GET    /export/csv           — export student list as CSV
 * GET    /export/json          — export student list as JSON
 */

const router = require("express").Router();
const path   = require("path");
const fs     = require("fs");

const Student   = require("../models/Student");
const { authenticateToken, authenticateDownload, isInstituteAllowed } = require("../middleware/auth");
const upload    = require("../middleware/upload");
const {
  googleDrive,
  getShortDriveUrl,
  uploadToDrive,
  uploadToLocal,
  deleteFromDrive,
  deleteLocalFile,
} = require("../services/driveService");

const IS_DEV = process.env.NODE_ENV !== "production";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Strip Drive tokens from a student document and ensure canonical short URL. */
const toSafeStudent = (s) => {
  const { googleDriveAccessToken, googleDriveRefreshToken, ...safe } = s;

  const isLocal =
    safe.marksheet?.isLocal ||
    (safe.marksheet?.googleDriveFileId && safe.marksheet.googleDriveFileId.startsWith("local_"));

  if (safe.marksheet?.googleDriveFileId && !isLocal) {
    safe.marksheet.googleDriveUrl = getShortDriveUrl(safe.marksheet.googleDriveFileId);
  }

  return safe;
};

// ---------------------------------------------------------------------------
// POST /student
// ---------------------------------------------------------------------------
router.post("/", authenticateToken, upload.single("marksheet"), async (req, res) => {
  try {
    const { firstName, lastName } = req.body;
    if (!firstName?.trim() || !lastName?.trim()) {
      return res.status(400).json({ error: "First name and last name are required" });
    }

    // 1. Save locally as fallback (instant)
    let marksheetData = null;
    if (req.file) {
      marksheetData = uploadToLocal(req.file.buffer, req.file.originalname, req.file.mimetype);
    }

    // 2. Persist to MongoDB immediately
    const student = new Student({
      firstName: firstName.trim(),
      lastName:  lastName.trim(),
      marksheet: marksheetData,
      createdBy: req.user.userId,
      // Save institute for admin-level data isolation
      instituteName: req.user.instituteName || "",
    });
    await student.save();

    // 3. Respond instantly
    res.status(201).json({ message: "Student added", student: student.toJSON() });

    // 4. Background: upload to Drive if available
    if (req.file && googleDrive.isReady()) {
      (async () => {
        try {
          const driveData = await uploadToDrive(req.file.buffer, req.file.originalname, req.file.mimetype);
          student.marksheet = driveData;
          await student.save();

          // Remove local temp file
          if (marksheetData?.googleDriveFileId) {
            deleteLocalFile(marksheetData.googleDriveFileId);
          }
          console.log(`✓ Background Drive sync complete for ${student._id}`);
        } catch (err) {
          console.error(`✗ Background Drive sync failed for ${student._id}:`, err.message);
        }
      })();
    }
  } catch (err) {
    console.error("✗ POST /student:", err.message);
    res.status(500).json({ error: "Failed to create student: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /student  (paginated)
// ---------------------------------------------------------------------------
router.get("/", authenticateToken, async (req, res) => {
  try {
    if (IS_DEV) console.log("Logged user:", req.user.userId, "| GET /student list");
    const page  = parseInt(req.query.page, 10)  || 1;
    const limit = parseInt(req.query.limit, 10) || 50;
    const skip  = (page - 1) * limit;

    // institute_admin sees all students in their institute;
    // everyone else sees only their own records
    let query;
    if (req.user.role === "institute_admin" && req.user.instituteName) {
      query = { instituteName: req.user.instituteName };
    } else if (req.user.role === "super_admin" || req.user.role === "university_admin") {
      query = {}; // cross-institute access
    } else {
      query = { createdBy: req.user.userId };
    }

    const [students, total] = await Promise.all([
      Student.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Student.countDocuments(query),
    ]);

    res.json({
      students: students.map(toSafeStudent),
      currentPage:   page,
      totalPages:    Math.ceil(total / limit),
      totalStudents: total,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to retrieve students: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /student/:id
// ---------------------------------------------------------------------------
router.get("/:id", authenticateToken, async (req, res) => {
  try {
    if (IS_DEV) console.log("Logged user:", req.user.userId, "| GET /student/" + req.params.id);
    const student = await Student.findById(req.params.id).lean();
    if (!student) return res.status(404).json({ error: "Student not found" });

    const isOwner = student.createdBy?.toString() === req.user.userId.toString();
    const isInstAdmin = req.user.role === "institute_admin" &&
      isInstituteAllowed(req, student.instituteName);
    const isSuperAdmin = req.user.role === "super_admin" || req.user.role === "university_admin";

    if (!isOwner && !isInstAdmin && !isSuperAdmin) {
      return res.status(403).json({ error: "Access denied." });
    }

    res.json(toSafeStudent(student));
  } catch (err) {
    res.status(500).json({ error: "Failed to retrieve student: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// PUT /student/:id
// ---------------------------------------------------------------------------
router.put("/:id", authenticateToken, upload.single("marksheet"), async (req, res) => {
  try {
    if (IS_DEV) console.log("Logged user:", req.user.userId, "| PUT /student/" + req.params.id);
    const student = await Student.findById(req.params.id);
    if (!student) return res.status(404).json({ error: "Student not found" });

    const isOwner = student.createdBy?.toString() === req.user.userId.toString();
    const isInstAdmin = req.user.role === "institute_admin" &&
      isInstituteAllowed(req, student.instituteName);
    const isSuperAdmin = req.user.role === "super_admin" || req.user.role === "university_admin";

    if (!isOwner && !isInstAdmin && !isSuperAdmin) {
      return res.status(403).json({ error: "Access denied." });
    }

    if (req.body.firstName) student.firstName = req.body.firstName.trim();
    if (req.body.lastName)  student.lastName  = req.body.lastName.trim();

    if (!req.file) {
      await student.save();
      return res.json({ message: "Student updated", student });
    }

    // File replacement: save locally first, respond instantly, then move to Drive in background
    const oldMarksheet = { ...student.marksheet };
    student.marksheet  = uploadToLocal(req.file.buffer, req.file.originalname, req.file.mimetype);
    await student.save();

    res.json({ message: "Student updated", student });

    (async () => {
      try {
        // Delete old file
        if (oldMarksheet.googleDriveFileId) {
          if (oldMarksheet.isLocal) deleteLocalFile(oldMarksheet.googleDriveFileId);
          else if (googleDrive.isReady()) await deleteFromDrive(oldMarksheet.googleDriveFileId);
        }

        if (googleDrive.isReady()) {
          const driveData = await uploadToDrive(req.file.buffer, req.file.originalname, req.file.mimetype);
          deleteLocalFile(student.marksheet.googleDriveFileId);
          student.marksheet = driveData;
          await student.save();
          console.log(`✓ Background Drive update complete for ${student._id}`);
        }
      } catch (err) {
        console.error("✗ Background update error:", err.message);
      }
    })();
  } catch (err) {
    res.status(500).json({ error: "Failed to update student: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /student/:id  (admin only)
// ---------------------------------------------------------------------------
router.delete(
  "/:id",
  authenticateToken,
  async (req, res) => {
    try {
      if (IS_DEV) console.log("Logged user:", req.user.userId, "| DELETE /student/" + req.params.id);
      const student = await Student.findById(req.params.id);
      if (!student) return res.status(404).json({ error: "Student not found" });

      const isOwner = student.createdBy?.toString() === req.user.userId.toString();
      const isInstAdmin = req.user.role === "institute_admin" &&
        isInstituteAllowed(req, student.instituteName);
      const isSuperAdmin = req.user.role === "super_admin" || req.user.role === "university_admin";

      if (!isOwner && !isInstAdmin && !isSuperAdmin) {
        return res.status(403).json({ error: "Access denied." });
      }

      await Student.findByIdAndDelete(req.params.id);
      res.json({ message: "Student and associated documents permanently deleted." });

      // Background: clean up files
      (async () => {
        try {
          if (student.marksheet?.isLocal) {
            deleteLocalFile(student.marksheet.googleDriveFileId);
          } else if (student.marksheet?.googleDriveFileId && googleDrive.isReady()) {
            await deleteFromDrive(student.marksheet.googleDriveFileId);
          }
        } catch (err) {
          console.error("✗ Background file cleanup error:", err.message);
        }
      })();
    } catch (err) {
      res.status(500).json({ error: "Failed to delete student: " + err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /student/:id/marksheet  — redirect to the actual file URL
// ---------------------------------------------------------------------------
router.get("/:id/marksheet", authenticateToken, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).lean();
    if (!student || !student.marksheet?.googleDriveUrl) {
      return res.status(404).send("Marksheet not found");
    }

    // Security: ensure user can only access their own students' marksheets
    if (student.createdBy?.toString() !== req.user.userId.toString()) {
      console.warn(`[Security] User ${req.user.userId} attempted to access marksheet of student ${req.params.id} owned by ${student.createdBy}`);
      return res.status(403).send("Access denied.");
    }

    if (IS_DEV) console.log("Logged user:", req.user.userId, "| Accessing marksheet for student:", req.params.id);

    const isLocal =
      student.marksheet.isLocal ||
      student.marksheet.googleDriveFileId?.startsWith("local_");

    const targetUrl =
      student.marksheet.googleDriveFileId && !isLocal
        ? getShortDriveUrl(student.marksheet.googleDriveFileId)
        : student.marksheet.googleDriveUrl;

    res.redirect(targetUrl);
  } catch (err) {
    res.status(500).send("Error retrieving marksheet");
  }
});

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

/**
 * getExportData(userId, req)
 * Fetches students for export. Scoped by:
 *   - institute_admin → all students in their institute
 *   - super_admin / university_admin → all students
 *   - everyone else → only their own uploaded students
 */
const getExportData = async (userId, req) => {
  let query;
  if (req && req.user.role === "institute_admin" && req.user.instituteName) {
    query = { instituteName: req.user.instituteName };
  } else if (req && (req.user.role === "super_admin" || req.user.role === "university_admin")) {
    query = {};
  } else {
    query = { createdBy: userId };
  }

  const students = await Student.find(query).sort({ createdAt: -1 }).lean();
  return students.map((s, i) => {
    const isLocal =
      s.marksheet?.isLocal || s.marksheet?.googleDriveFileId?.startsWith("local_");

    const marksheetUrl =
      s.marksheet?.googleDriveFileId && !isLocal
        ? getShortDriveUrl(s.marksheet.googleDriveFileId)
        : (s.marksheet?.googleDriveUrl || null);

    return {
      No:           i + 1,
      FirstName:    s.firstName,
      LastName:     s.lastName,
      MarksheetUrl: marksheetUrl || "Not uploaded",
    };
  });
};

// GET /export/excel
router.get("/export/excel", authenticateDownload, async (req, res) => {
  try {
    const XLSX = require("xlsx");
    const rows = await getExportData(req.user.userId, req);
    const data = rows.map((r) => ({
      No:        r.No,
      FirstName: r.FirstName,
      LastName:  r.LastName,
      Marksheet:
        r.MarksheetUrl !== "Not uploaded"
          ? { v: r.MarksheetUrl, l: { Target: r.MarksheetUrl } }
          : "Not uploaded",
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Students");
    res.attachment("Student_Data.xlsx");
    res.send(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  } catch (err) {
    res.status(500).json({ error: "Export failed" });
  }
});

// GET /export/csv
router.get("/export/csv", authenticateDownload, async (req, res) => {
  try {
    const XLSX = require("xlsx");
    const rows = await getExportData(req.user.userId, req);
    const data = rows.map((r) => ({ No: r.No, FirstName: r.FirstName, LastName: r.LastName, Marksheet: r.MarksheetUrl }));
    const ws   = XLSX.utils.json_to_sheet(data);
    res.attachment("Student_Data.csv");
    res.send(XLSX.utils.sheet_to_csv(ws));
  } catch (err) {
    res.status(500).json({ error: "Export failed" });
  }
});

// GET /export/json
router.get("/export/json", authenticateDownload, async (req, res) => {
  try {
    const rows = await getExportData(req.user.userId, req);
    const data = rows.map(({ MarksheetUrl, ...r }) => ({ ...r, Marksheet: MarksheetUrl }));
    res.attachment("Student_Data.json");
    res.send(JSON.stringify(data, null, 2));
  } catch (err) {
    res.status(500).json({ error: "Export failed" });
  }
});

module.exports = router;
