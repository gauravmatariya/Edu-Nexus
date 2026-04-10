/**
 * routes/activities.js — Activity record CRUD, import, export, and bulk save.
 *
 * GET    /activities                          — fetch all stored records
 * GET    /activity-files                      — list file names (admin only)
 * POST   /activity/bulk                       — bulk save parsed data
 * POST   /activity                            — single record + Google Sheets sync
 * PUT    /activity/:fileName/:section/:index  — update a record
 * DELETE /activity/:fileName/:section/:index  — delete a record
 * POST   /import/excel                        — parse uploaded Excel (no save)
 * GET    /export/activities                   — download activity Excel
 */

const router       = require("express").Router();
const googleSheets = require("../googleSheets");

const { activityStore, saveActivityStore } = require("../config/activityStore");
const { authenticateToken, authorizeRoles, authenticateDownload } = require("../middleware/auth");
const upload = require("../middleware/upload");
const { uploadToDrive, uploadToLocal } = require("../services/driveService");

// Section metadata (kept here since it's tightly coupled to the activity routes)
const SECTION_TEMPLATE = {
  "Research Grant":                                        ["Sr. No.", "Institute Name", "Department Name", "Country", "Funding Agency", "Name of the Scheme", "Principal Investigator / Co-Investigator", "Project Title", "Duration", "Project Sanction Date", "Funding Agency Type", "Details of Collaboration (if any)", "Details of the research project", "Proof Document"],
  "Conference Participation by Faculty / Students":        ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author / Co-author", "Title of the paper", "Conference Details", "National / International", "Organizers Details", "Dates of the conference", "Venue", "Proof Document"],
  "Seed Money":                                            ["Sr. No.", "Project Code", "Faculty Name", "Name of Sub Department", "Name of the Scheme", "Principal Investigator / Co-investigator", "Project Title", "Duration", "Project Sanction Date", "Project Start Date", "Project Completion Date", "Total Project Cost", "Funding Agency Type", "Details of Collaboration", "Details of the Research Project", "Amount Utilized in Rs", "Status of Project", "Month & Year", "Proof Document"],
  "Research Paper / Conference Paper Publication":         ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author(s)", "Title of the Research Article", "Name of the Journal", "Volume", "Issue", "Page No.", "Month of Publication", "Year of Publication", "ISSN / ISBN number", "Name of Publisher", "Indexed in", "Published article WebLink", "Proof Document"],
  "Book/Book Chapters":                                    ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author(s)", "Title of the book chapter", "Name of the book", "Volume", "Issue", "Page No.", "Year of Publication", "ISSN / ISBN number", "Name of Publisher", "Published chapter WebLink", "Proof Document"],
  "Consultancy":                                           ["Sr. No.", "Institute Name", "Department Name", "Country", "Sponsoring agency / Name of the Industry", "Names of Principal investigator / Co-investigator", "Project title", "Duration", "Project Start date", "Project Completion date", "Total Project cost", "Sponsoring agency Type", "Details of Collaboration", "Details of the consultancy project", "Proof Document"],
  "Patent Details":                                        ["Sr. No.", "Institute Name", "Department Name", "Country", "Inventor(s) name", "Applicant name", "Title of the patent", "Country of filing the patent", "Patent Application Number", "Patent Application Date", "Publication number", "Publication date", "Patent number", "Date of patent", "Details of Inventions", "Proof Document"],
  "E-Content Developed":                                   ["Sr. No.", "Institute Name", "Department Name", "Country", "Teacher's Name", "Name of Module developed", "Platform", "Content Launching Date", "Link to the content", "Month & Year", "Proof Document"],
  "Workshops / Seminar / Symposium / FDP / STTP Organized by the Institute": ["Sr. No.", "Institute Name", "Department Name", "Country", "Year", "Details of Workshops / Seminar", "Number of Participants", "Date(s)", "Convenor name", "Organizing committee details", "Sponsoring agency details", "Amount Received (INR)", "Mode of event", "Proof Document"],
  "Fellowships":                                           ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of Research fellow", "Type of the fellowship", "Fellowship Amount (INR)", "Year of enrolment", "Sponsoring agency", "Duration of fellowship", "Qualifying exam", "Remarks", "Proof Document"],
  "Award/Recognitions won by Faculty / Students":          ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the Awardee", "Name of the Awarding Agency", "Date of Award", "Award / Recognition Details", "Category", "Award in the field of", "Remarks", "Proof Document"],
  "Career Counseling & Guidance":                          ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of program", "Date", "Activity Conducted", "No of students attended / participated", "Remarks", "Month & Year", "Link of Report", "Proof Document"],
  "Capacity & Skill Development Programs for Students":    ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of program", "Date", "Activity Conducted", "No of students attended / participated", "Sponsoring Agency", "Remarks", "Month & Year", "Link of Report", "Proof Document"],
  "Sports / Events / Competitions / Cultural Programs organized by Department": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the Event", "Type of event", "From Date", "To Date", "No of participants", "Online / Offline", "Venue", "Link of Report", "Proof Document"],
  "Professional Development / Administrative Training":    ["Sr. No.", "Institute Name", "Department Name", "Country", "Employee Code", "Name of Teaching / Non Teaching Staff", "Teaching / Non Teaching", "Name of the Training", "Details of training", "From", "To", "No. of participants", "Online / Offline", "Venue", "Proof Document"],
  "Students Qualifying Exams":                             ["Sr. No.", "Institute Name", "Department Name", "Country", "Student Name", "Exam (NET/GATE/etc.)", "Rank/Score", "Proof Document"],
  "Students Undergoing Online Courses":                    ["Sr. No.", "Institute Name", "Department Name", "Country", "Student Roll No", "Name of Program", "Title of Course", "Platform Name", "Registration No", "From", "To", "Completed", "Credits Transferred", "No of students offered Online Courses", "Link", "Proof Document"],
  "Faculty Development Program Attended by Faculty":       ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of Faculty who attended", "Title of Program", "From", "To", "National / International", "Organizer Details", "Dates of Conference", "Online / Offline", "Venue", "Proof Document"],
  "Collaboration / MoU":                                   ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of Collaborating Organization", "Name of Institution / Industry", "Date of Signing MoU", "Duration of MoU", "Scope of MoU", "Beneficiary Details", "Remarks", "Proof Document"],
  "PhD Award":                                             ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the PhD scholar", "Name of Guide / Co-Guide", "Title of Thesis", "Year of Registration", "Year of Award of PhD", "Subject Areas", "Remarks", "Proof Document"],
  "Placement Details":                                     ["Sr. No.", "Institute Name", "Department Name", "Country", "Batch Size", "No of Students Applied", "Name of the Company", "Academic Year", "Number of Students Placed", "Maximum Salary Offered", "Minimum Salary Offered", "Median Salary Offered", "Proof Document"],
};

const SECTION_ORDER = Object.keys(SECTION_TEMPLATE);

/** Return the scoped fileName for faculty/student users. */
const scopedFileName = (req, fileName) => req.user.username;

// ---------------------------------------------------------------------------
// GET /activities
// ---------------------------------------------------------------------------
router.get("/activities", authenticateToken, (req, res) => {
  const { role, userId, username } = req.user;
  console.log(`[Data Isolation] GET /activities | user=${userId} (${username}) role=${role}`);

  // Admin/super_admin can see all users' activity data
  if (role === "super_admin" || role === "admin") {
    return res.json(activityStore);
  }

  // Faculty/student: only own data, keyed by username
  const scoped = {};
  if (activityStore[username]) {
    scoped[username] = activityStore[username];
  }
  return res.json(scoped);
});

// ---------------------------------------------------------------------------
// GET /activity-files  (admin view)
// ---------------------------------------------------------------------------
router.get(
  "/activity-files",
  authenticateToken,
  authorizeRoles("super_admin", "admin"),
  (req, res) => {
    const files = Object.entries(activityStore).map(([name, sections]) => ({
      name,
      totalRecords: Object.values(sections).reduce((s, arr) => s + arr.length, 0),
      sectionCount: Object.keys(sections).filter((k) => sections[k].length > 0).length,
    }));
    res.json(files);
  }
);

// ---------------------------------------------------------------------------
// POST /activity/bulk — bulk save (from ExcelManager or ImportExcel review)
// ---------------------------------------------------------------------------
router.post("/activity/bulk", authenticateToken, async (req, res) => {
  try {
    let { fileName, parsedData } = req.body;
    fileName = scopedFileName(req, fileName);

    if (!fileName?.trim() || !parsedData) {
      return res.status(400).json({ error: "Missing fileName or parsedData" });
    }

    // ── Role-based section access guard ──────────────────────────────────
    const { role } = req.user;
    if (role !== "super_admin" && role !== "admin") {
      const { Module } = require("../models/Module");
      const allModules = await Module.find({});
      const sectionToModule = {};
      allModules.forEach(m => { sectionToModule[m.sheetSection] = m; });

      for (const { section } of parsedData) {
        const mod = sectionToModule[section];
        if (mod && !mod.role_access.includes(role)) {
          return res.status(403).json({
            error: `Access denied: your role (${role}) cannot submit to "${section}".`,
          });
        }
      }
    }
    // ────────────────────────────────────────────────────────────────────

    if (!activityStore[fileName]) activityStore[fileName] = {};

    let totalSaved = 0;
    parsedData.forEach(({ section, rows }) => {
      if (!activityStore[fileName][section]) activityStore[fileName][section] = [];
      rows.forEach((r) => {
        activityStore[fileName][section].push(r);
        totalSaved++;
      });
    });

    saveActivityStore(activityStore);
    console.log(`✓ Bulk saved ${totalSaved} records into [${fileName}]`);
    res.json({ message: `Successfully saved ${totalSaved} records.` });
  } catch (err) {
    res.status(500).json({ error: "Failed to bulk save: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /activity — single record with optional Google Sheets sync
// ---------------------------------------------------------------------------
router.post("/activity", authenticateToken, upload.single("proofDocument"), async (req, res) => {
  try {
    const { sectionName, values } = req.body;
    if (!sectionName || !values) {
      return res.status(400).json({ error: "Missing sectionName or values" });
    }

    let parsedValues = [];
    try {
      parsedValues = JSON.parse(values);
    } catch {
      return res.status(400).json({ error: "values must be a valid JSON array string" });
    }

    const SPREADSHEET_ID = process.env.SPREADSHEET_ID;

    // Optional duplicate check against Sheets
    if (SPREADSHEET_ID) {
      try {
        const isDuplicate = await googleSheets.checkDuplicate(SPREADSHEET_ID, sectionName, parsedValues);
        if (isDuplicate) {
          return res.status(409).json({ error: "Duplicate record detected." });
        }
      } catch (err) {
        console.error("Duplicate check failed:", err.message); // non-blocking
      }
    }

    // Save to local store
    let fileName = scopedFileName(req, req.body.fileName || "Default");
    if (!activityStore[fileName]) activityStore[fileName] = {};
    if (!activityStore[fileName][sectionName]) activityStore[fileName][sectionName] = [];
    activityStore[fileName][sectionName].push([...parsedValues]);
    saveActivityStore(activityStore);

    // Respond immediately (background Sheets sync below)
    res.status(202).json({ message: "Data queued for insertion", status: "processing" });

    // Background: upload file + insert into Google Sheets
    (async () => {
      try {
        let driveLink = "No Document";

        if (req.file) {
          const { googleDrive } = require("../services/driveService");
          if (googleDrive.isReady()) {
            const { getOrCreateFolder } = googleDrive;
            const rootFolderId     = await googleDrive.getOrCreateFolder("Faculty Activity Documents", null);
            const categoryFolderId = await googleDrive.getOrCreateFolder(sectionName, rootFolderId);
            const driveData = await uploadToDrive(req.file.buffer, req.file.originalname, req.file.mimetype, categoryFolderId);
            driveLink = driveData.googleDriveUrl;
          } else {
            const localData = uploadToLocal(req.file.buffer, req.file.originalname, req.file.mimetype);
            driveLink = localData.googleDriveUrl;
          }

          // Inject drive link into row
          const insertIdx = req.body.fileInsertIndex !== undefined
            ? parseInt(req.body.fileInsertIndex, 10)
            : null;
          if (insertIdx !== null) parsedValues.splice(insertIdx, 0, driveLink);
          else parsedValues.push(driveLink);
        }

        if (!SPREADSHEET_ID) {
          console.warn("⚠ SPREADSHEET_ID not set — skipping Google Sheets sync");
          return;
        }

        await googleSheets.insertDataInSection(SPREADSHEET_ID, sectionName, parsedValues);
      } catch (bgErr) {
        console.error("✗ Background activity processing failed:", bgErr.message);
      }
    })();

  } catch (err) {
    console.error("✗ POST /activity:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to process activity: " + err.message });
    }
  }
});

// ---------------------------------------------------------------------------
// PUT /activity/:fileName/:section/:index
// ---------------------------------------------------------------------------
router.put("/activity/:fileName/:section/:index", authenticateToken, (req, res) => {
  try {
    const { fileName, section, index } = req.params;

    if (fileName !== req.user.username) {
      return res.status(403).json({ error: "Access denied." });
    }

    const idx = parseInt(index, 10);
    if (!activityStore[fileName]?.[section]?.[idx]) {
      return res.status(404).json({ error: "Record not found" });
    }

    activityStore[fileName][section][idx] = req.body.values;
    saveActivityStore(activityStore);
    res.json({ message: "Record updated" });
  } catch (err) {
    res.status(500).json({ error: "Failed to update record: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /activity/:fileName/:section/:index
// ---------------------------------------------------------------------------
router.delete("/activity/:fileName/:section/:index", authenticateToken, (req, res) => {
  try {
    const { fileName, section, index } = req.params;

    if (fileName !== req.user.username) {
      return res.status(403).json({ error: "Access denied." });
    }

    const idx = parseInt(index, 10);
    if (!activityStore[fileName]?.[section]?.[idx]) {
      return res.status(404).json({ error: "Record not found" });
    }

    activityStore[fileName][section].splice(idx, 1);
    if (activityStore[fileName][section].length === 0) delete activityStore[fileName][section];
    if (Object.keys(activityStore[fileName]).length === 0)  delete activityStore[fileName];

    saveActivityStore(activityStore);
    res.json({ message: "Record deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete record: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /import/excel — parse uploaded Excel, return JSON (don't save yet)
// ---------------------------------------------------------------------------
router.post("/import/excel", authenticateToken, upload.single("excelFile"), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const rawName  = req.file.originalname || "Imported_File";
    let fileName   = rawName.replace(/\.(xlsx|xls)$/i, "").trim() || "Imported_File";
    fileName = scopedFileName(req, fileName);

    const XLSX    = require("xlsx");
    const wb      = XLSX.read(req.file.buffer, { type: "buffer" });
    const ws      = wb.Sheets[wb.SheetNames[0]];
    const allRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

    const normalizedOrder = SECTION_ORDER.map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, ""));
    let currentSection = null;
    let expectHeaders  = false;
    let currentHeaders = [];
    const sectionsMap  = {};
    let importedCount  = 0;

    for (const row of allRows) {
      const isEmpty = !row || row.every((c) => !c || c.toString().trim() === "");
      if (isEmpty) continue;

      const rowStr = row.map((c) => (c ? c.toString() : "")).join("").toLowerCase().replace(/[^a-z0-9]/g, "");
      const matchIdx = normalizedOrder.findIndex((ns) => rowStr.includes(ns) && rowStr.length > 3);

      if (matchIdx !== -1) {
        currentSection = SECTION_ORDER[matchIdx];
        if (!sectionsMap[currentSection]) {
          sectionsMap[currentSection] = { section: currentSection, headers: [], rows: [] };
        }
        expectHeaders = true;
        continue;
      }

      if (!currentSection) continue;

      if (expectHeaders) {
        currentHeaders = row.slice(1).map((c) => (c ? c.toString().trim() : ""));
        sectionsMap[currentSection].headers = currentHeaders;
        expectHeaders = false;
        continue;
      }

      const values = row.slice(1).map((c) => (c ? c.toString().trim() : ""));
      if (values.every((v) => v === "")) continue;
      sectionsMap[currentSection].rows.push(values);
      importedCount++;
    }

    const parsedData = Object.values(sectionsMap);
    console.log(`✓ Parsed ${importedCount} records from [${fileName}] (${parsedData.length} sections)`);

    res.json({
      message:    `Parsed ${importedCount} records from "${rawName}"`,
      count:      importedCount,
      fileName,
      parsedData,
    });
  } catch (err) {
    console.error("✗ Excel import failed:", err.message);
    res.status(500).json({ error: "Failed to parse Excel: " + err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /export/activities — download activity data as Excel
// ---------------------------------------------------------------------------
router.get("/export/activities", authenticateDownload, (req, res) => {
  try {
    // ALWAYS force the filename to the user's username for export
    const fileName = req.user.username;

    if (!fileName || !activityStore[fileName]) {
      return res.status(400).json({ error: "No data found to export." });
    }

    const fileData  = activityStore[fileName];
    const XLSX      = require("xlsx");
    const wb        = XLSX.utils.book_new();
    const sheetData = [];
    let rowCounter  = 0;

    for (const sectionName of SECTION_ORDER) {
      if (sheetData.length > 0) sheetData.push([]);
      sheetData.push([sectionName]);
      sheetData.push(SECTION_TEMPLATE[sectionName] || ["Sr. No.", "Data"]);

      const records = fileData[sectionName] || [];
      if (records.length > 0) {
        records.forEach((record, idx) => sheetData.push([idx + 1, ...record]));
        rowCounter += records.length;
      } else {
        sheetData.push([]);
      }
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    const colWidths = [];
    sheetData.forEach((row) => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws["!cols"] = colWidths.map((w) => ({ wch: Math.min(w, 60) }));

    XLSX.utils.book_append_sheet(wb, ws, "UFAMS Activity Data");
    const excelBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const safeFileName = fileName.replace(/[^a-zA-Z0-9_-]/g, "_");
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.send(excelBuffer);

    console.log(`✓ Exported [${fileName}]: ${rowCounter} records`);
  } catch (err) {
    console.error("✗ Export failed:", err.message);
    res.status(500).json({ error: "Failed to export: " + err.message });
  }
});

module.exports = router;
