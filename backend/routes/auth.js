/**
 * routes/auth.js — Login, Signup, Logout, Google OAuth routes.
 */

const router  = require("express").Router();
const bcrypt  = require("bcryptjs");
const jwt     = require("jsonwebtoken");
const googleDrive = require("../googleDrive");

const { User }             = require("../models/User");
const { JWT_SECRET }       = require("../middleware/auth");

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

// ---------------------------------------------------------------------------
// Google OAuth (for Drive / Sheets integration)
// ---------------------------------------------------------------------------

/** Redirect browser to Google's OAuth consent screen. */
router.get("/google", (req, res) => {
  try {
    const authUrl = googleDrive.getAuthUrl();
    res.redirect(authUrl);
  } catch (err) {
    console.error("Auth URL error:", err.message);
    res.status(500).send("Auth URL generation error: " + err.message);
  }
});

/** Google OAuth callback — exchanges code for tokens. */
router.get("/google/callback", async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.status(400).json({ error: "Missing authorization code" });

    await googleDrive.exchangeCodeForToken(code);
    console.log("✓ Google Drive authentication successful");

    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    res.redirect(`${frontendUrl}?auth_success=true`);
  } catch (err) {
    console.error("OAuth callback error:", err.message);
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
    res.redirect(`${frontendUrl}?auth_error=${encodeURIComponent(err.message)}`);
  }
});

/** Check whether Google Drive is authenticated. */
router.get("/google/status", (req, res) => {
  res.json({
    authenticated: googleDrive.isReady(),
    message: googleDrive.isReady()
      ? "✓ Google Drive authenticated"
      : "⚠ Google Drive not authenticated",
  });
});

/** Get the Google profile of the authenticated Drive user. */
router.get("/user", async (req, res) => {
  if (!googleDrive.isReady()) {
    return res.status(401).json({ error: "Not authenticated with Google Drive" });
  }
  const profile = await googleDrive.getUserProfile();
  res.json(profile || {});
});

// ---------------------------------------------------------------------------
// Local JWT Auth
// ---------------------------------------------------------------------------

/** POST /auth/login — validate credentials, return JWT + role. */
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: "Please enter username and password" });
    }

    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const token = jwt.sign(
      { userId: user._id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    console.log(`✓ Login: ${user.username} (${user.role})`);
    res.json({
      token,
      role:        user.role,
      username:    user.username,
      displayName: user.displayName || user.username,
    });
  } catch (err) {
    console.error("✗ POST /auth/login:", err.message);
    res.status(500).json({ error: "Login failed. Please try again." });
  }
});

/** POST /auth/logout — stateless; client discards the token. */
router.post("/logout", (req, res) => {
  res.json({ message: "Logged out successfully" });
});

/** POST /auth/signup — register a new user account (faculty or student). */
router.post("/signup", async (req, res) => {
  try {
    const {
      fullName, username, password, mobile, email,
      dateOfBirth, enrollmentNumber, role,
    } = req.body;

    // ── Required field check ──────────────────────────────────────────────
    const required = { fullName, username, password, mobile, email, dateOfBirth, role };
    for (const [key, val] of Object.entries(required)) {
      if (!val || !String(val).trim()) {
        return res.status(400).json({ success: false, message: "All fields are required", field: key });
      }
    }

    if (role === "student" && (!enrollmentNumber || !String(enrollmentNumber).trim())) {
      return res.status(400).json({ success: false, message: "All fields are required", field: "enrollmentNumber" });
    }

    // ── Format validation ─────────────────────────────────────────────────
    const fUsername   = username.trim().toLowerCase();
    const fEmail      = email.trim().toLowerCase();
    const fMobile     = mobile.replace(/\s/g, "");
    const fFullName   = fullName.trim();
    const fEnrollment = (enrollmentNumber || "").trim();

    if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(fEmail)) {
      return res.status(400).json({ success: false, message: "Invalid email format", field: "email" });
    }
    if (!/^\d{10}$/.test(fMobile)) {
      return res.status(400).json({ success: false, message: "Mobile must be exactly 10 digits", field: "mobile" });
    }
    if (!/^[a-z0-9_]{3,30}$/.test(fUsername)) {
      return res.status(400).json({ success: false, message: "Username must be 3–30 characters", field: "username" });
    }
    if (!["faculty", "student"].includes(role)) {
      return res.status(400).json({ success: false, message: "Role must be Faculty or Student", field: "role" });
    }

    // ── Duplicate checks ──────────────────────────────────────────────────
    const dupChecks = [
      { field: "username",         query: { username: fUsername },              msg: "Username already exists"        },
      { field: "email",            query: { email: fEmail },                    msg: "Email already registered"       },
      { field: "mobile",           query: { mobile: fMobile },                  msg: "Mobile number already used"     },
    ];
    if (role === "student" && fEnrollment) {
      dupChecks.push({ field: "enrollmentNumber", query: { enrollmentNumber: fEnrollment }, msg: "Enrollment number already registered" });
    }

    for (const { field, query, msg } of dupChecks) {
      const exists = await User.findOne(query);
      if (exists) return res.status(409).json({ success: false, message: msg, field });
    }

    // ── Create user ───────────────────────────────────────────────────────
    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = await User.create({
      username:         fUsername,
      passwordHash,
      role,
      fullName:         fFullName,
      displayName:      fFullName,
      email:            fEmail,
      mobile:           fMobile,
      dateOfBirth,
      enrollmentNumber: fEnrollment,
      isSeeded:         false,
    });

    const token = jwt.sign(
      { userId: newUser._id, username: newUser.username, role: newUser.role },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    console.log(`✓ Signup: ${newUser.username} (${newUser.role})`);
    res.status(201).json({
      success:     true,
      message:     "Account created successfully! Welcome aboard.",
      token,
      role:        newUser.role,
      username:    newUser.username,
      displayName: newUser.fullName,
    });
  } catch (err) {
    console.error("✗ POST /auth/signup:", err.message);
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || "field";
      return res.status(409).json({ success: false, message: `${field} already exists.`, field });
    }
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: "Signup failed. Please try again." });
    }
  }
});

module.exports = router;
