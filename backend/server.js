require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const cors = require("cors");
const googleDrive = require("./googleDrive");
const googleSheets = require("./googleSheets");
const fs = require("fs");
const path = require("path");
const compression = require("compression");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "AcademicPortal_SuperSecretKey_2026!";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

const app = express();

const SPREADSHEET_ID =
  process.env.SPREADSHEET_ID && !process.env.SPREADSHEET_ID.includes("YOUR_")
    ? process.env.SPREADSHEET_ID
    : "1Cbl2AxoHb5rFoGxgkkQfeLcyUhDrDBi86_Ebcw1V0G0";

console.log(`✓ Spreadsheet ID: ${SPREADSHEET_ID}`);

/* =======================
   Activity Data Store (JSON File)
   ======================= */
const ACTIVITY_STORE_PATH = path.join(__dirname, "activityStore.json");

const SECTION_TEMPLATE = {
  "Research Grant": ["Sr. No.", "Institute Name", "Department Name", "Country", "Funding Agency", "Name of the Scheme", "Principal Investigator / Co-Investigator", "Project Title", "Duration", "Project Sanction Date", "Funding Agency Type", "Details of Collaboration (if any)", "Details of the research project", "Proof Document"],
  "Conference Participation by Faculty / Students": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author / Co-author", "Title of the paper", "Conference Details", "National / International", "Organizers Details", "Dates of the conference", "Venue", "Proof Document"],
  "Seed Money": ["Sr. No.", "Project Code", "Faculty Name", "Name of Sub Department", "Name of the Scheme", "Principal Investigator / Co-investigator", "Project Title", "Duration", "Project Sanction Date", "Project Start Date", "Project Completion Date", "Total Project Cost", "Funding Agency Type", "Details of Collaboration", "Details of the Research Project", "Amount Utilized in Rs", "Status of Project", "Month & Year", "Proof Document"],
  "Research Paper / Conference Paper Publication": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author(s)", "Title of the Research Article", "Name of the Journal", "Volume", "Issue", "Page No.", "Month of Publication", "Year of Publication", "ISSN / ISBN number", "Name of Publisher", "Indexed in", "Published article WebLink", "Proof Document"],
  "Book / Book Chapters": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the author(s)", "Title of the book chapter", "Name of the book", "Volume", "Issue", "Page No.", "Year of Publication", "ISSN / ISBN number", "Name of Publisher", "Published chapter WebLink", "Proof Document"],
  "Consultancy": ["Sr. No.", "Institute Name", "Department Name", "Country", "Sponsoring agency / Name of the Industry", "Names of Principal investigator / Co-investigator", "Project title", "Duration", "Project Start date", "Project Completion date", "Total Project cost", "Sponsoring agency Type", "Details of Collaboration", "Details of the consultancy project", "Proof Document"],
  "Patent Details": ["Sr. No.", "Institute Name", "Department Name", "Country", "Inventor(s) name", "Applicant name", "Title of the patent", "Country of filing the patent", "Patent Application Number", "Patent Application Date", "Publication number", "Publication date", "Patent number", "Date of patent", "Details of Inventions", "Proof Document"],
  "E Contents Developed by Faculties": ["Sr. No.", "Institute Name", "Department Name", "Country", "Teacher's Name", "Name of Module developed", "Platform", "Content Launching Date", "Link to the content", "Month & Year", "Proof Document"],
  "Workshops / Seminar / Symposium / FDP / STTP Organized": ["Sr. No.", "Institute Name", "Department Name", "Country", "Year", "Details of Workshops / Seminar", "Number of Participants", "Date(s)", "Convenor name", "Organizing committee details", "Sponsoring agency details", "Amount Received (INR)", "Mode of event", "Proof Document"],
  "Fellowships": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of Research fellow", "Type of the fellowship", "Fellowship Amount (INR)", "Year of enrolment", "Sponsoring agency", "Duration of fellowship", "Qualifying exam", "Remarks", "Proof Document"],
  "Award / Recognitions won by Faculty / Students": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the Awardee", "Name of the Awarding Agency", "Date of Award", "Award / Recognition Details", "Category", "Award in the field of", "Remarks", "Proof Document"],
  "Career Counseling & Guidance": ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of program", "Date", "Activity Conducted", "No of students attended / participated", "Remarks", "Month & Year", "Link of Report", "Proof Document"],
  "Capacity & Skill Development Programs": ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of program", "Date", "Activity Conducted", "No of students attended / participated", "Sponsoring Agency", "Remarks", "Month & Year", "Link of Report", "Proof Document"],
  "Sports / Cultural / Events": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the Event", "Type of event", "From Date", "To Date", "No of participants", "Online / Offline", "Venue", "Link of Report", "Proof Document"],
  "Professional Development / Administrative Training": ["Sr. No.", "Institute Name", "Department Name", "Country", "Employee Code", "Name of Teaching / Non Teaching Staff", "Teaching / Non Teaching", "Name of the Training", "Details of training", "From", "To", "No. of participants", "Online / Offline", "Venue", "Proof Document"],
  "Students Qualifying National / International Exams": ["Sr. No.", "Institute Name", "Department Name", "Country", "Student Name", "Exam (NET/GATE/etc.)", "Rank/Score", "Proof Document"],
  "Students Undergoing Online Courses": ["Sr. No.", "Institute Name", "Department Name", "Country", "Student Roll No", "Name of Program", "Title of Course", "Platform Name", "Registration No", "From", "To", "Completed", "Credits Transferred", "No of students offered Online Courses", "Link", "Proof Document"],
  "Faculty Development Program Attended": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of Faculty who attended", "Title of Program", "From", "To", "National / International", "Organizer Details", "Dates of Conference", "Online / Offline", "Venue", "Proof Document"],
  "Collaboration / MoU": ["Sr. No.", "Institute Name", "Department Name", "Country", "Details of Collaborating Organization", "Name of Institution / Industry", "Date of Signing MoU", "Duration of MoU", "Scope of MoU", "Beneficiary Details", "Remarks", "Proof Document"],
  "PhD Award": ["Sr. No.", "Institute Name", "Department Name", "Country", "Name of the PhD scholar", "Name of Guide / Co-Guide", "Title of Thesis", "Year of Registration", "Year of Award of PhD", "Subject Areas", "Remarks", "Proof Document"],
  "Placement Details": ["Sr. No.", "Institute Name", "Department Name", "Country", "Batch Size", "No of Students Applied", "Name of the Company", "Academic Year", "Number of Students Placed", "Maximum Salary Offered", "Minimum Salary Offered", "Median Salary Offered", "Proof Document"]
};

// Ordered list of sections for the export template
const SECTION_ORDER = [
  "Research Grant",
  "Conference Participation by Faculty / Students",
  "Seed Money",
  "Research Paper / Conference Paper Publication",
  "Book / Book Chapters",
  "Consultancy",
  "Patent Details",
  "E Contents Developed by Faculties",
  "Workshops / Seminar / Symposium / FDP / STTP Organized",
  "Fellowships",
  "Award / Recognitions won by Faculty / Students",
  "Career Counseling & Guidance",
  "Capacity & Skill Development Programs",
  "Sports / Cultural / Events",
  "Professional Development / Administrative Training",
  "Students Qualifying National / International Exams",
  "Students Undergoing Online Courses",
  "Faculty Development Program Attended",
  "Collaboration / MoU",
  "PhD Award",
  "Placement Details"
];

function loadActivityStore() {
  try {
    if (fs.existsSync(ACTIVITY_STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(ACTIVITY_STORE_PATH, "utf-8"));
      // Migrate old flat format {section: rows[]} → {"Default": {section: rows[]}}
      const keys = Object.keys(raw);
      if (keys.length > 0 && Array.isArray(raw[keys[0]])) {
        console.log("⚠ Migrating old flat store format to file-grouped format");
        return { "Default": raw };
      }
      return raw;
    }
  } catch (err) {
    console.warn("⚠ Failed to load activity store, starting fresh:", err.message);
  }
  return {};
}

function saveActivityStore(store) {
  try {
    fs.writeFileSync(ACTIVITY_STORE_PATH, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.error("✗ Failed to save activity store:", err.message);
  }
}

// Load existing store on startup
let activityStore = loadActivityStore();
const fileCount = Object.keys(activityStore).length;
const totalRecs = Object.values(activityStore).reduce((sum, f) => sum + Object.values(f).reduce((s2, arr) => s2 + arr.length, 0), 0);
console.log(`✓ Activity store loaded (${fileCount} files, ${totalRecs} total records)`);


/* =======================
   Middleware
   ======================= */
app.use(helmet());
app.use(compression());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);
app.use(cors({
  origin: process.env.FRONTEND_URL || "*",
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

// Serve uploaded files statically
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

/* =======================
   MongoDB Connection
   ======================= */

if (!process.env.MONGODB_URI) {
  console.error("❌ MONGODB_URI not found in .env file");
  process.exit(1);
}

const mongoOptions = {
  maxPoolSize: 10,
  minPoolSize: 5,
  socketTimeoutMS: 45000,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  connectTimeoutMS: 10000,
  family: 4
};

mongoose.connect(process.env.MONGODB_URI, mongoOptions)
  .then(() => console.log("✓ MongoDB Atlas connected successfully"))
  .catch(err => {
    console.error("✗ MongoDB connection failed:", err);
    process.exit(1);
  });

mongoose.connection.on("disconnected", () => {
  console.warn("⚠ MongoDB disconnected");
});

mongoose.connection.on("error", err => {
  console.error("MongoDB error:", err);
});

/* =======================
   Google Drive Service
   ======================= */

const oauthClient = googleDrive.initializeOAuth();

// Enhanced Startup Validation matches user request for stability
if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
  console.error("\n[!] CRITICAL: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET missing");
} else if (oauthClient) {
  if (googleDrive.isReady()) {
    console.log("✓ Google Drive credentials loaded from storage");
  } else {
    console.log("ℹ Google Drive waiting for authentication.");
  }
}

/* =======================
   Multer (Memory Storage)
   ======================= */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ];
    allowed.includes(file.mimetype)
      ? cb(null, true)
      : cb(new Error("Invalid file type"));
  }
});

/* =======================
   Schema
   ======================= */
const studentSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true },
  lastName: { type: String, required: true, trim: true },
  marksheet: {
    googleDriveFileId: String,      // Google Drive file ID
    googleDriveUrl: String,          // Shareable Google Drive URL
    fileName: String,                // Original file name
    contentType: String,             // MIME type
    uploadedAt: { type: Date, default: Date.now },
    isLocal: { type: Boolean, default: false } // Flag for local files
  }
}, { timestamps: true });

// Optimize indexes for sorting and searching
studentSchema.index({ firstName: 1 });
studentSchema.index({ lastName: 1 });
studentSchema.index({ createdAt: -1 });

// Remove sensitive data from responses
studentSchema.methods.toJSON = function () {
  const obj = this.toObject();
  return obj;
};

const Student = mongoose.model("Student", studentSchema);

/* =======================
   User Schema (Auth System)
   ======================= */
const userSchema = new mongoose.Schema({
  // Core auth fields
  username:         { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash:     { type: String, required: true },
  role:             { type: String, enum: ["super_admin", "admin", "faculty", "student"], required: true },
  createdBy:        { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, // tracks who created this account
  
  // Profile fields (populated at signup)
  fullName:         { type: String, default: "", trim: true },
  displayName:      { type: String, default: "" },
  email:            { type: String, default: "", trim: true, lowercase: true },
  mobile:           { type: String, default: "" },
  dateOfBirth:      { type: String, default: "" },   // stored as YYYY-MM-DD string
  enrollmentNumber: { type: String, default: "" },   // unique for students
  
  // Meta
  isSeeded:         { type: Boolean, default: false } // marks auto-created default accounts
}, { timestamps: true });

// Sparse unique index on email (allows multiple empty strings for seeded users)
userSchema.index({ email: 1 }, { unique: true, sparse: true, partialFilterExpression: { email: { $gt: "" } } });
// Sparse unique index on enrollmentNumber
userSchema.index({ enrollmentNumber: 1 }, { unique: true, sparse: true, partialFilterExpression: { enrollmentNumber: { $gt: "" } } });

const User = mongoose.model("User", userSchema);

// Seed default users if none exist
async function seedDefaultUsers() {
  try {
    // 1. Enforce Super Admin existence
    const hasSuperAdmin = await User.exists({ role: "super_admin" });
    if (!hasSuperAdmin) {
      // Create identical to standard, but explicitly "super_admin"
      const passwordHash = await bcrypt.hash("SuperAdmin@1234", 10);
      await User.create({
        username: "superadmin",
        passwordHash,
        role: "super_admin",
        displayName: "Super Admin",
        fullName: "System Super Administrator",
        isSeeded: true
      });
      console.log("✓ Super Admin seeded (superadmin)");
    }

    // 2. Seed basic roles if absolutely empty
    const count = await User.countDocuments({ role: { $ne: "super_admin" } });
    if (count === 0) {
      const defaults = [
        { username: "admin",   password: "Admin@1234",   role: "admin",   displayName: "Administrator",  fullName: "System Administrator" },
        { username: "faculty", password: "Faculty@1234", role: "faculty", displayName: "Faculty Member",  fullName: "Demo Faculty" },
        { username: "student", password: "Student@1234", role: "student", displayName: "Student User",    fullName: "Demo Student" }
      ];
      for (const u of defaults) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        await User.create({ username: u.username, passwordHash, role: u.role, displayName: u.displayName, fullName: u.fullName, isSeeded: true });
      }
      console.log("✓ Default roles seeded (admin, faculty, student)");
    } else {
      console.log(`✓ Regular user accounts found (${count} users)`);
    }
  } catch (err) {
    console.error("✗ User seeding failed:", err.message);
  }
}

// Run seeding after DB connection
mongoose.connection.once("open", () => {
  seedDefaultUsers();
});



/* =======================
   Helper: Extract Drive File ID from URL
   ======================= */
const extractDriveFileId = (url) => {
  if (!url) return null;
  const match = url.match(/\/file\/d\/([a-zA-Z0-9-_]+)|id=([a-zA-Z0-9-_]+)/);
  return match ? (match[1] || match[2]) : null;
};

/* =======================
   Helper: Generate Short Drive URL
   ======================= */
const getShortDriveUrl = (fileId) => {
  if (!fileId) return null;
  return `https://drive.google.com/file/d/${fileId}`;
};

/* =======================
   Helper: Handle Google Drive Upload
   ======================= */
async function uploadToDrive(buffer, originalName, mimeType, folderId = null) {
  if (!googleDrive.isReady()) {
    throw new Error("Google Drive not authenticated. Please authenticate first via /auth/google");
  }

  try {
    const data = await googleDrive.uploadFile(buffer, originalName, mimeType, folderId);
    return {
      googleDriveFileId: data.fileId,
      googleDriveUrl: getShortDriveUrl(data.fileId), // Use short URL
      fileName: data.fileName,
      contentType: data.mimeType
    };
  } catch (error) {
    console.error("Drive upload failed:", error.message);
    throw error;
  }
};

/* =======================
   Helper: Local File Upload
   ======================= */
const uploadToLocal = (fileBuffer, originalName, mimeType) => {
  try {
    const fileName = `${Date.now()}_${originalName.replace(/\s+/g, "_")}`;
    const uploadPath = path.join(__dirname, "uploads", fileName);

    fs.writeFileSync(uploadPath, fileBuffer);
    console.log(`✓ File saved locally: ${fileName}`);

    // Return URL structure compatible with frontend
    const serverUrl = process.env.API_URL || `http://localhost:${PORT}`;
    return {
      googleDriveFileId: "local_" + fileName,
      googleDriveUrl: `${serverUrl}/uploads/${fileName}`,
      fileName: originalName,
      contentType: mimeType,
      isLocal: true
    };
  } catch (error) {
    console.error("Local upload failed:", error.message);
    throw new Error("Failed to save file locally");
  }
};

/* =======================
   Helper: Delete from Google Drive
   ======================= */
const deleteFromDrive = async (fileId) => {
  if (!googleDrive.isReady()) {
    console.warn("⚠ Google Drive not authenticated, skipping file deletion");
    return false;
  }

  try {
    return await googleDrive.deleteFile(fileId);
  } catch (error) {
    console.warn(`⚠ Failed to delete file ${fileId} from Drive:`, error.message);
    return false;
  }
};

/* =======================
   Auth Routes
   ======================= */

// Redirect to Google OAuth login
app.get("/auth/google", (req, res) => {
  try {
    const authUrl = googleDrive.getAuthUrl();
    res.redirect(authUrl);
  } catch (error) {
    console.error("Auth URL generation error:", error.message);
    res.status(500).send("Auth URL generation error: " + error.message);
  }
});

// OAuth callback
app.get("/auth/google/callback", async (req, res) => {
  try {
    const { code } = req.query;

    if (!code) {
      return res.status(400).json({ error: "Missing authorization code" });
    }

    await googleDrive.exchangeCodeForToken(code);

    console.log("✓ Google Drive authentication successful");

    // Redirect back to frontend
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    res.redirect(`${frontendUrl}?auth_success=true`);
  } catch (error) {
    console.error("OAuth callback error:", error.message);
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    res.redirect(`${frontendUrl}?auth_error=${encodeURIComponent(error.message)}`);
  }
});

// Check authentication status
app.get("/auth/google/status", (req, res) => {
  res.json({
    authenticated: googleDrive.isReady(),
    message: googleDrive.isReady()
      ? "✓ Google Drive authenticated"
      : "⚠ Google Drive not authenticated"
  });
});

// Get User Profile
app.get("/auth/user", async (req, res) => {
  if (!googleDrive.isReady()) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const profile = await googleDrive.getUserProfile();
  res.json(profile || {});
});

/* =======================
   Login / Logout Routes
   ======================= */

// POST /auth/login — validate credentials, return JWT + role
app.post("/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    // Validate non-empty
    if (!username || !password) {
      return res.status(400).json({ error: "Please enter username and password" });
    }

    // Find user (case-insensitive, trimmed)
    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      // Generic message to prevent username enumeration
      return res.status(401).json({ error: "Invalid username or password" });
    }

    // Compare password
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    // Sign JWT
    const token = jwt.sign(
      { userId: user._id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      token,
      role: user.role,
      username: user.username,
      displayName: user.displayName || user.username
    });

    console.log(`✓ Login: ${user.username} (${user.role})`);
  } catch (err) {
    console.error("✗ POST /auth/login error:", err.message);
    res.status(500).json({ error: "Login failed. Please try again." });
  }
});

// POST /auth/logout — stateless; client should discard the token
app.post("/auth/logout", (req, res) => {
  res.json({ message: "Logged out successfully" });
});

// POST /auth/signup — register a new user account
app.post("/auth/signup", async (req, res) => {
  try {
    const {
      fullName, username, password, mobile, email,
      dateOfBirth, enrollmentNumber, role
    } = req.body;

    // ── Field presence validation ──────────────────────────────────────────
    // Prevent submission if required fields are missing
    const required = { fullName, username, password, mobile, email, dateOfBirth, role };
    for (const [key, val] of Object.entries(required)) {
      if (!val || !String(val).trim()) {
        return res.status(400).json({ success: false, message: "All fields are required", field: key });
      }
    }

    // Students must provide enrollment number
    if (role === "student" && (!enrollmentNumber || !String(enrollmentNumber).trim())) {
      return res.status(400).json({ success: false, message: "All fields are required", field: "enrollmentNumber" });
    }

    // Trim all input fields
    const fFullName = fullName.trim();
    const fUsername = username.trim().toLowerCase();
    const fEmail = email.trim().toLowerCase();
    const fMobile = mobile.replace(/\s/g, "");
    const fEnrollment = (enrollmentNumber || "").trim();

    // ── Format validations ─────────────────────────────────────────────────
    // Email stricter regex
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(fEmail)) {
      return res.status(400).json({ success: false, message: "Invalid email format", field: "email" });
    }

    // Mobile — exactly 10 digits
    if (!/^\d{10}$/.test(fMobile)) {
      return res.status(400).json({ success: false, message: "Mobile number must be exactly 10 digits", field: "mobile" });
    }

    // Username — alphanumeric + underscore, 3-30 chars
    if (!/^[a-z0-9_]{3,30}$/.test(fUsername)) {
      return res.status(400).json({ success: false, message: "Username must be 3-30 characters", field: "username" });
    }

    // Role validation
    if (!["admin", "faculty", "student"].includes(role)) {
      return res.status(400).json({ success: false, message: "Role must be Admin, Faculty, or Student", field: "role" });
    }

    // ── Duplicate checks ───────────────────────────────────────────────────
    const existingUsername = await User.findOne({ username: fUsername });
    if (existingUsername) {
      return res.status(409).json({ success: false, message: "Username already exists", field: "username" });
    }

    const existingEmail = await User.findOne({ email: fEmail });
    if (existingEmail) {
      return res.status(409).json({ success: false, message: "Email already registered", field: "email" });
    }

    const existingMobile = await User.findOne({ mobile: fMobile });
    if (existingMobile) {
      return res.status(409).json({ success: false, message: "Mobile number already used", field: "mobile" });
    }

    if (role === "student" && fEnrollment) {
      const existingEnrollment = await User.findOne({ enrollmentNumber: fEnrollment });
      if (existingEnrollment) {
        return res.status(409).json({ success: false, message: "Enrollment number already registered", field: "enrollmentNumber" });
      }
    }

    // ── Create the user ────────────────────────────────────────────────────
    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = await User.create({
      username: fUsername,
      passwordHash,
      role,
      fullName: fFullName,
      displayName: fFullName,
      email: fEmail,
      mobile: fMobile,
      dateOfBirth: dateOfBirth,
      enrollmentNumber: fEnrollment,
      isSeeded: false
    });

    // Auto-login: issue a JWT
    const token = jwt.sign(
      { userId: newUser._id, username: newUser.username, role: newUser.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.status(201).json({
      success: true,
      message: "Account created successfully! Welcome aboard.",
      token,
      role: newUser.role,
      username: newUser.username,
      displayName: newUser.fullName
    });

    console.log(`✓ Signup: ${newUser.username} (${newUser.role})`);
  } catch (err) {
    console.error("✗ POST /auth/signup error:", err.message);
    // Handle Mongoose duplicate key errors gracefully
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || "field";
      return res.status(409).json({ success: false, message: `${field} already exists/registered.`, field });
    }
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: "Signup failed. Please try again." });
    }
  }
});



/* =======================
   RBAC Authentication & Authorization Middlewares
   ======================= */

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Access denied. No token provided." });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid token." });
    req.user = user; // { userId, username, role, iat, exp }
    next();
  });
};

const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden. You do not have permission to perform this action." });
    }
    next();
  };
};

/* =======================
   User Management Routes (RBAC Protected)
   ======================= */

// GET /api/users — Fetch users based on role
app.get("/api/users", authenticateToken, authorizeRoles("super_admin", "admin"), async (req, res) => {
  try {
    let query = {};
    if (req.user.role === "admin") {
      // Admin sees only faculty and students
      query = { role: { $in: ["faculty", "student"] } };
    }
    // SuperAdmin sees everyone (query = {})
    
    // exclude passwords
    const users = await User.find(query, { passwordHash: 0 }).sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

// POST /api/users — Create user protected route
app.post("/api/users", authenticateToken, authorizeRoles("super_admin", "admin"), async (req, res) => {
  try {
    const { username, password, role, fullName, email, mobile, dateOfBirth, enrollmentNumber } = req.body;
    
    // RBAC Creation Logic
    if (req.user.role === "admin" && (role === "admin" || role === "super_admin")) {
      return res.status(403).json({ error: "Admins cannot create other admins or super admins." });
    }
    if (req.user.role === "super_admin" && role === "super_admin") {
      return res.status(403).json({ error: "There can be only one super admin." });
    }
    
    // Basic validation
    if (!username || !password || !role) {
       return res.status(400).json({ error: "Username, password and role are required" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = await User.create({
      username: username.trim().toLowerCase(),
      passwordHash,
      role,
      fullName: fullName?.trim(),
      displayName: fullName?.trim(),
      email: email?.trim().toLowerCase(),
      mobile: mobile?.replace(/\s/g, ""),
      dateOfBirth,
      enrollmentNumber: enrollmentNumber?.trim(),
      createdBy: req.user.userId,
      isSeeded: false
    });

    res.status(201).json({ message: "User created successfully", user: { username: newUser.username, role: newUser.role }});
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "User already exists with those unique credentials" });
    res.status(500).json({ error: "Error creating user" });
  }
});

// DELETE /api/users/:id — Delete user
app.delete("/api/users/:id", authenticateToken, authorizeRoles("super_admin", "admin"), async (req, res) => {
  try {
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "User not found" });

    if (req.user.role === "admin" && (targetUser.role === "admin" || targetUser.role === "super_admin")) {
      return res.status(403).json({ error: "Admins cannot delete other admins or super admins." });
    }
    if (targetUser.role === "super_admin") {
      return res.status(403).json({ error: "Super Admin cannot be deleted." });
    }

    await User.findByIdAndDelete(req.params.id);
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: "Error deleting user" });
  }
});

// PATCH /api/users/:id/role — Promote/Demote User Role
app.patch("/api/users/:id/role", authenticateToken, authorizeRoles("super_admin"), async (req, res) => {
  try {
    const { role } = req.body;
    if (!["admin", "faculty", "student"].includes(role)) {
      return res.status(400).json({ error: "Invalid role specified." });
    }
    
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "User not found" });
    
    if (targetUser.role === "super_admin") {
      return res.status(403).json({ error: "Cannot change the role of Super Admin." });
    }

    targetUser.role = role;
    await targetUser.save();
    
    res.json({ message: "User role updated successfully", role: targetUser.role });
  } catch (err) {
    res.status(500).json({ error: "Error updating user role" });
  }
});

/* =======================
   Student Routes
   ======================= */

// CREATE
app.post("/student", authenticateToken, upload.single("marksheet"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "File required" });
    }

    if (!req.body.firstName || !req.body.lastName) {
      return res.status(400).json({ error: "First and last names are required" });
    }

    // 1. Immediately save to local disk
    const localData = uploadToLocal(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    // 2. Save DB immediately
    const student = new Student({
      firstName: req.body.firstName,
      lastName: req.body.lastName,
      marksheet: localData,
      createdBy: req.user.userId
    });

    try {
      await student.save();
    } catch (saveError) {
      console.error("✗ MongoDB save error:", saveError.message);
      return res.status(500).json({ error: "Failed to save student record to database." });
    }

    // 3. Return Success immediately (~0.1s response)
    res.status(201).json({ message: "Student added", student: student.toJSON() });

    // 4. Background Drive Upload
    if (googleDrive.isReady()) {
      (async () => {
        try {
          const driveData = await uploadToDrive(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype
          );

          // Update DB with Drive info
          student.marksheet = driveData;
          await student.save();

          // Delete local temp file
          const localFileName = localData.googleDriveFileId.substring(6);
          const filePath = path.join(__dirname, "uploads", localFileName);
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
          console.log(`✓ Background sync complete for ${student._id}`);
        } catch (err) {
          console.error(`✗ Background Drive sync failed for ${student._id}:`, err.message);
        }
      })();
    }
  } catch (err) {
    console.error("✗ POST /student error:", err.message);
    res.status(500).json({ error: "Failed to create student: " + err.message });
  }
});

// READ (Paginated)
app.get("/student", authenticateToken, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    let query = {};
    if (req.user.role === "faculty" || req.user.role === "student") {
      query.createdBy = req.user.userId;
    }

    const [students, total] = await Promise.all([
      Student.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Student.countDocuments(query)
    ]);

    // Convert to safe JSON (exclude tokens) and format URLs
    const safeStudents = students.map(s => {
      const { googleDriveAccessToken, googleDriveRefreshToken, ...safe } = s;

      // Ensure canonical short URL if fileId exists
      const isLocalFile = safe.marksheet?.isLocal ||
        (safe.marksheet?.googleDriveFileId && safe.marksheet.googleDriveFileId.startsWith("local_"));

      if (safe.marksheet?.googleDriveFileId && !isLocalFile) {
        safe.marksheet.googleDriveUrl = getShortDriveUrl(safe.marksheet.googleDriveFileId);
      }

      return safe;
    });

    res.json({
      students: safeStudents,
      currentPage: page,
      totalPages: Math.ceil(total / limit),
      totalStudents: total
    });
  } catch (err) {
    console.error("✗ GET /student error:", err.message);
    res.status(500).json({ error: "Failed to retrieve students: " + err.message });
  }
});

// GET single student
app.get("/student/:id", authenticateToken, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).lean();
    if (!student) return res.status(404).json({ error: "Student not found" });

    // Scoping
    if ((req.user.role === "faculty" || req.user.role === "student") && 
        student.createdBy && student.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ error: "Access denied." });
    }

    // Ensure canonical short URL if fileId exists
    const isLocalFile = student.marksheet?.isLocal ||
      (student.marksheet?.googleDriveFileId && student.marksheet.googleDriveFileId.startsWith("local_"));

    if (student.marksheet?.googleDriveFileId && !isLocalFile) {
      student.marksheet.googleDriveUrl = getShortDriveUrl(student.marksheet.googleDriveFileId);
    }

    res.json(student);
  } catch (err) {
    res.status(500).json({ error: "Failed to retrieve student: " + err.message });
  }
});

// UPDATE
app.put("/student/:id", authenticateToken, upload.single("marksheet"), async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) {
      return res.status(404).json({ error: "Student not found" });
    }

    // Scoping
    if ((req.user.role === "faculty" || req.user.role === "student") && 
        student.createdBy && student.createdBy.toString() !== req.user.userId) {
      return res.status(403).json({ error: "Access denied." });
    }

    if (req.body.firstName) student.firstName = req.body.firstName;
    if (req.body.lastName) student.lastName = req.body.lastName;

    if (req.file) {
      // 1. Save local instantly
      const localData = uploadToLocal(req.file.buffer, req.file.originalname, req.file.mimetype);
      const oldDriveId = student.marksheet?.googleDriveFileId;
      const wasOldLocal = student.marksheet?.isLocal;

      student.marksheet = localData;

      try {
        await student.save();
      } catch (err) {
        return res.status(500).json({ error: "Failed to update database record" });
      }

      // 2. Return instantly
      res.json({ message: "Student updated", student });

      // 3. Background process
      (async () => {
        try {
          // Delete old file
          if (oldDriveId) {
            if (wasOldLocal && oldDriveId.startsWith("local_")) {
              const oldFilePath = path.join(__dirname, "uploads", oldDriveId.substring(6));
              if (fs.existsSync(oldFilePath)) fs.unlinkSync(oldFilePath);
            } else if (!wasOldLocal && googleDrive.isReady()) {
              await deleteFromDrive(oldDriveId);
            }
          }

          if (googleDrive.isReady()) {
            const driveData = await uploadToDrive(req.file.buffer, req.file.originalname, req.file.mimetype);
            student.marksheet = driveData;
            await student.save();

            // Delete temp local
            const tempFilePath = path.join(__dirname, "uploads", localData.googleDriveFileId.substring(6));
            if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
            console.log(`✓ Background update complete for ${student._id}`);
          }
        } catch (err) {
          console.error("✗ Background update error:", err.message);
        }
      })();
      return; // Stop execution here because we already sent a response
    }

    try {
      await student.save();
    } catch (saveError) {
      return res.status(500).json({ error: "Failed to update record in database: " + saveError.message });
    }

    res.json({ message: "Student updated", student });
  } catch (err) {
    res.status(500).json({ error: "Failed to update student: " + err.message });
  }
});

// DELETE
app.delete("/student/:id", authenticateToken, authorizeRoles("super_admin", "admin"), async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) {
      return res.status(404).json({ error: "Student not found" });
    }

    // Step 1: Delete DB record completely instantly
    try {
      await Student.findByIdAndDelete(req.params.id);
    } catch (dbErr) {
      console.error("✗ MongoDB deletion failed:", dbErr.message);
      return res.status(500).json({ error: "MongoDB record failed to delete: " + dbErr.message });
    }

    // Step 2: Return instant success
    res.json({ message: "Student and associated documents permanently deleted." });

    // Step 3: Background cleanup for files
    (async () => {
      try {
        if (student.marksheet?.isLocal && student.marksheet?.fileName) {
          let localFileName = student.marksheet.googleDriveFileId;
          if (localFileName && localFileName.startsWith("local_")) {
            localFileName = localFileName.substring(6);
            const filePath = path.join(__dirname, "uploads", localFileName);
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
              console.log(`✓ Background: Deleted local file: ${localFileName}`);
            }
          }
        }

        if (student.marksheet?.googleDriveFileId && !student.marksheet.isLocal && googleDrive.isReady()) {
          await deleteFromDrive(student.marksheet.googleDriveFileId);
          console.log(`✓ Background: Deleted from Drive: ${student.marksheet.googleDriveFileId}`);
        }
      } catch (err) {
        console.error("✗ Background file cleanup error:", err.message);
      }
    })();

  } catch (err) {
    console.error("✗ DELETE /student error caught:", err.message);
    res.status(500).json({ error: "Failed to process delete request: " + err.message });
  }
});

// REDIRECT
app.get("/student/:id/marksheet", async (req, res) => {
  try {
    const student = await Student.findById(req.params.id).lean();
    if (!student?.marksheet?.googleDriveUrl) return res.status(442).send("Marksheet not found");

    // Check for local file flag or legacy local ID pattern
    const isLocalFile = student.marksheet.isLocal ||
      (student.marksheet.googleDriveFileId && student.marksheet.googleDriveFileId.startsWith("local_"));

    // Redirect to short URL if possible, otherwise stored URL
    const targetUrl = (student.marksheet.googleDriveFileId && !isLocalFile)
      ? getShortDriveUrl(student.marksheet.googleDriveFileId)
      : student.marksheet.googleDriveUrl;

    res.redirect(targetUrl);
  } catch (err) {
    res.status(500).send("Error retrieving marksheet");
  }
});

// Since window.open doesn't send auth headers, we read from token query parameter
const authenticateDownload = (req, res, next) => {
  const token = req.query.token;
  if (!token) return res.status(401).send("Access denied. No token provided.");

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).send("Invalid token.");
    req.user = user;
    next();
  });
};

app.get("/export/activities", authenticateDownload, async (req, res) => {
  try {
    let fileName = req.query.fileName;
    if (req.user.role === "faculty" || req.user.role === "student") {
        fileName = req.user.username; // enforce scoping
    }
    
    if (!fileName || !activityStore[fileName]) {
      return res.status(400).json({ error: "File name is required. Use ?fileName=<name>" });
    }

    const fileData = activityStore[fileName];
    const XLSX = require("xlsx");
    const wb = XLSX.utils.book_new();
    const sheetData = [];
    let rowCounter = 0;

    for (const sectionName of SECTION_ORDER) {
      if (sheetData.length > 0) sheetData.push([]);
      sheetData.push([sectionName]);
      const headers = SECTION_TEMPLATE[sectionName] || ["Sr. No.", "Data"];
      sheetData.push(headers);

      const records = fileData[sectionName] || [];
      if (records.length > 0) {
        records.forEach((record, idx) => {
          sheetData.push([idx + 1, ...record]);
        });
        rowCounter += records.length;
      } else {
        sheetData.push([]);
      }
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    const colWidths = [];
    sheetData.forEach(row => {
      (row || []).forEach((cell, ci) => {
        const len = cell ? cell.toString().length : 10;
        colWidths[ci] = Math.max(colWidths[ci] || 10, len + 4);
      });
    });
    ws['!cols'] = colWidths.map(w => ({ wch: Math.min(w, 60) }));

    XLSX.utils.book_append_sheet(wb, ws, "UFAMS Activity Data");
    const excelBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const safeFileName = fileName.replace(/[^a-zA-Z0-9_\-]/g, '_');
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}.xlsx"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.send(excelBuffer);

    console.log(`✓ Exported [${fileName}]: ${rowCounter} records`);
  } catch (error) {
    console.error("✗ Failed to export activities:", error.message);
    res.status(500).json({ error: "Failed to export activities: " + error.message });
  }
});


app.post("/activity", authenticateToken, upload.single("proofDocument"), async (req, res) => {
  try {
    const { sectionName, values } = req.body;

    if (!sectionName || !values) {
      return res.status(400).json({ error: "Missing sectionName or values in request body" });
    }

    let parsedValues = [];
    try {
      parsedValues = JSON.parse(values);
    } catch (e) {
      return res.status(400).json({ error: "Values must be a valid JSON array string" });
    }

    // 1. Synchronous Duplicate Check Validation
    if (SPREADSHEET_ID) {
      try {
        const isDuplicate = await googleSheets.checkDuplicate(SPREADSHEET_ID, sectionName, parsedValues);
        if (isDuplicate) {
          return res.status(409).json({ error: "Duplicate record detected. This entry already exists in the system." });
        }
      } catch (err) {
        console.error("Duplicate validation check failed:", err.message);
        // Fail-safe logic: allow insertion queueing if Sheets API timeouts purely on validation
      }
    }

    // Save to local activity store for export (file-grouped)
    let fileName = req.body.fileName || "Default";
    if (req.user.role === "faculty" || req.user.role === "student") {
        fileName = req.user.username; // Enforce scoping
    }

    if (!activityStore[fileName]) activityStore[fileName] = {};
    if (!activityStore[fileName][sectionName]) activityStore[fileName][sectionName] = [];
    activityStore[fileName][sectionName].push([...parsedValues]);
    saveActivityStore(activityStore);
    console.log(`✓ Saved to store: [${fileName}] → ${sectionName} (${activityStore[fileName][sectionName].length} total)`);

    // 2. Instantly return a 202 to the frontend for blazing fast feel (<0.5s)
    res.status(202).json({
      message: "Data has been queued for insertion",
      status: "processing"
    });

    // 2. Process File Upload & Google Sheet insertion asynchronously in background
    (async () => {
      try {
        let driveLink = "No Document";

        // Upload file to Google Drive if present
        if (req.file && googleDrive.isReady()) {
          // Resolve exact category folder 
          const rootFolderId = await googleDrive.getOrCreateFolder("Faculty Activity Documents", null);
          const categoryFolderId = await googleDrive.getOrCreateFolder(sectionName, rootFolderId);

          const driveData = await uploadToDrive(req.file.buffer, req.file.originalname, req.file.mimetype, categoryFolderId);
          driveLink = driveData.googleDriveUrl;
        } else if (req.file) {
          // Fallback to local if drive isn't ready
          const localData = uploadToLocal(req.file.buffer, req.file.originalname, req.file.mimetype);
          driveLink = localData.googleDriveUrl;
        }

        // Add file link to the row data
        if (req.file) {
          if (req.body.fileInsertIndex !== undefined) {
            const insertIndex = parseInt(req.body.fileInsertIndex, 10);
            parsedValues.splice(insertIndex, 0, driveLink);
          } else {
            parsedValues.push(driveLink);
          }
        }

        if (!SPREADSHEET_ID) {
          console.error("⚠ SPREADSHEET_ID not valid in .env. Cannot sync to sheets.");
          return;
        }

        // Map sectionName to Google Sheet section and append
        await googleSheets.insertDataInSection(SPREADSHEET_ID, sectionName, parsedValues);
      } catch (backgroundError) {
        console.error("✗ Background Activity processing failed:", backgroundError.message);
      }
    })();

  } catch (err) {
    console.error("✗ POST /activity error caught:", err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to process activity request: " + err.message });
    }
  }
});

/* =======================
   Activity CRUD & Import Routes
   ======================= */

// GET all stored activity records (file-grouped)
app.get("/activities", authenticateToken, (req, res) => {
  if (req.user.role === "faculty" || req.user.role === "student") {
    const scopedStore = {};
    if (activityStore[req.user.username]) {
      scopedStore[req.user.username] = activityStore[req.user.username];
    }
    return res.json(scopedStore);
  }
  res.json(activityStore);
});

// GET list of file names
app.get("/activity-files", authenticateToken, authorizeRoles("super_admin", "admin"), (req, res) => {
  // Only admins see the full list of files. Non-admins just use their username root.
  const files = Object.keys(activityStore).map(name => {
    const sections = activityStore[name];
    const totalRecords = Object.values(sections).reduce((s, arr) => s + arr.length, 0);
    const sectionCount = Object.keys(sections).filter(k => sections[k].length > 0).length;
    return { name, totalRecords, sectionCount };
  });
  res.json(files);
});

// UPDATE a specific record (file-grouped)
app.put("/activity/:fileName/:section/:index", authenticateToken, express.json(), (req, res) => {
  try {
    let { fileName, section, index } = req.params;
    if (req.user.role === "faculty" || req.user.role === "student") {
      if (fileName !== req.user.username) {
        return res.status(403).json({ error: "Access denied." });
      }
    }

    const idx = parseInt(index, 10);
    const { values } = req.body;

    if (!activityStore[fileName]?.[section]?.[idx]) {
      return res.status(404).json({ error: "Record not found" });
    }

    activityStore[fileName][section][idx] = values;
    saveActivityStore(activityStore);
    res.json({ message: "Record updated" });
  } catch (err) {
    res.status(500).json({ error: "Failed to update record: " + err.message });
  }
});

// DELETE a specific record (file-grouped)
app.delete("/activity/:fileName/:section/:index", authenticateToken, (req, res) => {
  try {
    let { fileName, section, index } = req.params;
    if (req.user.role === "faculty" || req.user.role === "student") {
      if (fileName !== req.user.username) {
        return res.status(403).json({ error: "Access denied." });
      }
    }

    const idx = parseInt(index, 10);

    if (!activityStore[fileName]?.[section]?.[idx]) {
      return res.status(404).json({ error: "Record not found" });
    }

    activityStore[fileName][section].splice(idx, 1);
    if (activityStore[fileName][section].length === 0) {
      delete activityStore[fileName][section];
    }
    if (Object.keys(activityStore[fileName]).length === 0) {
      delete activityStore[fileName];
    }
    saveActivityStore(activityStore);
    res.json({ message: "Record deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete record: " + err.message });
  }
});

// IMPORT Excel file (file-grouped) but DO NOT SAVE automatically
app.post("/import/excel", authenticateToken, upload.single("excelFile"), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const rawName = req.file.originalname || "Imported_File";
    let fileName = rawName.replace(/\.(xlsx|xls)$/i, '').trim() || "Imported_File";
    if (req.user.role === "faculty" || req.user.role === "student") {
      fileName = req.user.username; // Scoping
    }

    const XLSX = require("xlsx");
    const wb = XLSX.read(req.file.buffer, { type: "buffer" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const allRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

    const normalizedSectionOrder = SECTION_ORDER.map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));
    let importedCount = 0;
    let currentSection = null;
    let expectHeaders = false;
    let currentHeaders = [];
    const parsedSectionsMap = {};

    for (let i = 0; i < allRows.length; i++) {
      const row = allRows[i];
      const isEmpty = !row || row.length === 0 || row.every(c => !c || c.toString().trim() === '');
      if (isEmpty) continue;

      const rowStr = row.map(c => c ? c.toString() : '').join('').toLowerCase().replace(/[^a-z0-9]/g, '');

      const matchIdx = normalizedSectionOrder.findIndex(ns => rowStr.includes(ns) && rowStr.length > 3);
      if (matchIdx !== -1) {
        currentSection = SECTION_ORDER[matchIdx];
        if (!parsedSectionsMap[currentSection]) {
          parsedSectionsMap[currentSection] = { section: currentSection, headers: [], rows: [] };
        }
        expectHeaders = true;
        continue;
      }

      if (!currentSection) continue;

      if (expectHeaders) {
        // Assume first column is Sr No. Slice it so frontend receives correct headers
        currentHeaders = row.slice(1).map(c => c ? c.toString().trim() : '');
        parsedSectionsMap[currentSection].headers = currentHeaders;
        expectHeaders = false;
        continue;
      }

      const values = row.slice(1).map(c => c ? c.toString().trim() : '');
      if (values.every(v => v === '')) continue;

      parsedSectionsMap[currentSection].rows.push(values);
      importedCount++;
    }

    const parsedData = Object.values(parsedSectionsMap);
    
    console.log(`✓ Parsed ${importedCount} records from [${fileName}] (${parsedData.length} sections)`);
    res.json({
      message: `Parsed ${importedCount} records from "${rawName}"`,
      count: importedCount,
      fileName,
      parsedData
    });
  } catch (err) {
    console.error("✗ Excel import failed:", err.message);
    res.status(500).json({ error: "Failed to parse Excel: " + err.message });
  }
});

// BULK SAVE from dynamically parsed excel via Manage Excel UI
app.post("/activity/bulk", authenticateToken, (req, res) => {
  try {
    let { fileName, parsedData } = req.body;
    if (req.user.role === "faculty" || req.user.role === "student") {
      fileName = req.user.username; // Scoping
    }
    
    if (!fileName || !parsedData) {
      console.error("Missing data error. fileName:", !!fileName, "parsedData:", !!parsedData);
      return res.status(400).json({ error: "Missing data" });
    }

    if (!fileName.trim()) return res.status(400).json({ error: "Invalid file name" });

    if (!activityStore[fileName]) activityStore[fileName] = {};

    let totalSaved = 0;
    parsedData.forEach(sectionData => {
      const section = sectionData.section;
      const rows = sectionData.rows;
      if (!activityStore[fileName][section]) activityStore[fileName][section] = [];
      
      rows.forEach(r => {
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


const getExportData = async () => {
  const students = await Student.find().sort({ createdAt: -1 }).lean();
  // Return raw URL data for formatting in specific handlers
  return students.map((s, i) => {
    const isLocalFile = s.marksheet?.isLocal ||
      (s.marksheet?.googleDriveFileId && s.marksheet.googleDriveFileId.startsWith("local_"));

    const rawUrl = (s.marksheet?.googleDriveFileId && !isLocalFile)
      ? getShortDriveUrl(s.marksheet.googleDriveFileId)
      : (s.marksheet?.googleDriveUrl || null);

    return {
      No: i + 1,
      FirstName: s.firstName,
      LastName: s.lastName,
      MarksheetUrl: rawUrl || "Not uploaded"
    };
  });
};

app.get("/export/excel", async (req, res) => {
  try {
    const XLSX = require("xlsx");
    const rawData = await getExportData();

    // Transform for Excel with Hyperlinks
    const excelData = rawData.map(row => ({
      No: row.No,
      FirstName: row.FirstName,
      LastName: row.LastName,
      Marksheet: (row.MarksheetUrl !== "Not uploaded")
        ? { v: row.MarksheetUrl, l: { Target: row.MarksheetUrl } }
        : "Not uploaded"
    }));

    const ws = XLSX.utils.json_to_sheet(excelData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Students");

    // Let Express handle the proper MIME type and Content-Disposition headers automatically
    res.attachment("Student_Data.xlsx");

    // Write XLSX to buffer in memory
    const excelBuffer = XLSX.write(wb, {
      type: "buffer",
      bookType: "xlsx"
    });

    res.send(excelBuffer);
  } catch (err) {
    console.error("Excel export error:", err);
    res.status(500).json({ error: "Export failed" });
  }
});

app.get("/export/csv", async (req, res) => {
  try {
    const XLSX = require("xlsx");
    const rawData = await getExportData();

    // Transform for CSV with Formula
    const csvData = rawData.map(row => ({
      No: row.No,
      FirstName: row.FirstName,
      LastName: row.LastName,
      Marksheet: (row.MarksheetUrl !== "Not uploaded")
        ? row.MarksheetUrl
        : "Not uploaded"
    }));

    const ws = XLSX.utils.json_to_sheet(csvData);
    const csv = XLSX.utils.sheet_to_csv(ws);

    res.attachment("Student_Data.csv");
    res.send(csv);
  } catch (err) {
    console.error("CSV export error:", err);
    res.status(500).json({ error: "Export failed" });
  }
});

app.get("/export/json", async (req, res) => {
  try {
    const data = await getExportData();
    // Clean up key name for JSON
    const jsonData = data.map(row => ({
      ...row,
      Marksheet: row.MarksheetUrl, // Rename back to Marksheet for consistency if desired, or keep as MarksheetUrl
    }));
    // Remove temporary key if we renamed it, or just iterate to reshape
    const finalIds = jsonData.map(({ MarksheetUrl, ...rest }) => ({
      ...rest,
      Marksheet: MarksheetUrl
    }));

    res.attachment("Student_Data.json");
    res.send(JSON.stringify(finalIds, null, 2));
  } catch (err) {
    res.status(500).json({ error: "Export failed" });
  }
});

/* =======================
   Global Error Handler
   ======================= */
app.use((err, req, res, next) => {
  console.error("🔥 Global Error Caught:", err.message);
  res.status(500).json({ error: "Internal Server Error", details: err.message });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, 'localhost', () => {
  console.log(`✓ Server running on http://localhost:${PORT}`);
  console.log(`✓ Accepting requests on all local interfaces`);
});
