/**
 * routes/notifications.js
 *
 * GET    /api/notifications              — all notifications for logged-in user (institute-filtered)
 * PATCH  /api/notifications/:id/read    — mark as read
 * POST   /api/notifications/announce    — admin posts general announcement to institute
 * DELETE /api/notifications/:id         — delete a notification (own or admin)
 */

const express      = require("express");
const router       = express.Router();
const Notification = require("../models/Notification");
const { User }     = require("../models/User");
const { authenticateToken, authorizeRoles } = require("../middleware/auth");
const cache = require("../config/cache");

// ── GET all notifications for logged-in user (institute-isolated) ──────────
router.get("/", authenticateToken, async (req, res) => {
  try {
    const cacheKey = `notifs_${req.user.userId}`;
    const notifications = await cache.getOrSet(cacheKey, 15, () =>
      Notification.find({ userId: req.user.userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean()
    );
    res.json({ success: true, notifications });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── PATCH mark a notification as read ─────────────────────────────────────
router.patch("/:id/read", authenticateToken, async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      { read: true },
      { new: true, lean: true }
    );
    if (!notification) {
      return res.status(404).json({ success: false, message: "Notification not found." });
    }
    cache.invalidatePrefix(`notifs_${req.user.userId}`);
    res.json({ success: true, notification });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── POST post a general announcement (admin → institute users) ─────────────
router.post(
  "/announce",
  authenticateToken,
  authorizeRoles("super_admin", "university_admin", "institute_admin", "admin"),
  async (req, res) => {
    try {
      const { title, message, targetRoles } = req.body;
      if (!message) return res.status(400).json({ success: false, message: "Message is required." });

      const roles = Array.isArray(targetRoles) && targetRoles.length > 0
        ? targetRoles
        : ["faculty", "student"];

      const userQuery = { role: { $in: roles } };
      if (req.user.role !== "super_admin") {
        if (!req.user.instituteName) {
          return res.status(400).json({ success: false, message: "Admin has no institute name set." });
        }
        userQuery.instituteName = req.user.instituteName;
      }

      const users = await User.find(userQuery, { userId: 1, instituteName: 1 }).lean();
      if (users.length === 0) {
        return res.status(404).json({ success: false, message: "No users found for this announcement." });
      }

      const notifications = users.map(u => ({
        userId:        u.userId,
        instituteName: u.instituteName || req.user.instituteName || "",
        type:          "announcement",
        title:         title || "Announcement",
        message,
        moduleId:      "",
        read:          false,
      }));

      await Notification.insertMany(notifications);
      // Invalidate notification caches for affected users
      for (const u of users) {
        if (u.userId) cache.invalidatePrefix(`notifs_${u.userId}`);
      }
      res.json({ success: true, message: `Announcement sent to ${users.length} user(s).` });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
);

// ── DELETE a notification ──────────────────────────────────────────────────────
router.delete("/:id", authenticateToken, async (req, res) => {
  try {
    const query = { _id: req.params.id };
    const { role, instituteName, userId } = req.user;

    if (role === "super_admin" || role === "university_admin") {
      // Unrestricted — can delete any notification
    } else if (role === "institute_admin") {
      // institute_admin can only delete notifications scoped to their own institute
      query.instituteName = instituteName;
    } else {
      // Regular users can only delete their own notifications
      query.userId = userId;
    }

    const deleted = await Notification.findOneAndDelete(query);
    if (!deleted) return res.status(404).json({ success: false, message: "Notification not found." });
    cache.invalidatePrefix(`notifs_${req.user.userId}`);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
