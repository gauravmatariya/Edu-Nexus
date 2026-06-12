import React, { useState, useEffect, useCallback } from "react";
import ProfileDropdown from "../components/ProfileDropdown";
import { useTheme } from "../contexts/ThemeContext";
import { checkGoogleStatus, disconnectGoogleDrive, fetchNotifications, markNotificationRead } from "../services/api";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";

const VIEW_TITLES = {
  adminDashboard:  "Dashboard",
  facultyDashboard:"Dashboard",
  studentDashboard:"Dashboard",
  userManagement:  "Manage Users",
  excelManager:    "Excel Manager",
  moduleManager:   "Add New Module",
  addData:         "Add Data",
  studentRecords:  "My Records",
  facultyData:     "Faculty Data",
  userProfile:     "My Profile",
  assignedModules: "My Modules",
};

const ROLE_DISPLAY = {
  super_admin:      { label: "Super Admin",      color: "#f87171" },
  university_admin: { label: "University Admin", color: "#f472b6" },
  institute_admin:  { label: "Institute Admin",  color: "#c084fc" },
  admin:            { label: "Administrator",    color: "#a5b4fc" },
  faculty:          { label: "Faculty",          color: "#6ee7b7" },
  student:          { label: "Student",          color: "#fcd34d" },
};

function TopNavbar({ user, currentView, onNavigate, onLogout }) {
  const rd        = ROLE_DISPLAY[user?.role] || { label: "User", color: "#94a3b8" };
  const pageTitle = VIEW_TITLES[currentView] || "Portal";
  const { theme, toggleTheme } = useTheme();

  // ── Drive state ────────────────────────────────────────────────────────
  const [connected, setConnected] = useState(false);
  const [checking,  setChecking]  = useState(true);

  // ── Notifications state ────────────────────────────────────────────────
  const [notifications, setNotifications] = useState([]);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);

  const unreadCount = notifications.filter(n => !n.read).length;

  // ── Fetch real-time status from backend ───────────────────────────────
  const userId = user?.userId;

  // ── Fetch real-time status from backend ───────────────────────────────
  const fetchStatus = useCallback(() => {
    if (!userId) return;
    setChecking(true);
    checkGoogleStatus(userId)
      .then((res) => setConnected(!!res.connected))
      .catch(() => setConnected(false))
      .finally(() => setChecking(false));
  }, [userId]);

  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetchNotifications();
      if (res.success) setNotifications(res.notifications);
    } catch (err) {
      console.error("Failed to load notifications", err);
    }
  }, [userId]);

  // Run once when userId becomes available (after login / session restore)
  useEffect(() => {
    if (userId) {
      fetchStatus();
      loadNotifications();
    }
  }, [userId, fetchStatus, loadNotifications]);

  // ── After Google OAuth redirect, query param ?drive=connected is present.
  //    Wipe the param from the URL then refetch status so UI updates instantly.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("drive")) {
      // Remove the query param without reloading the page
      const clean = window.location.pathname;
      window.history.replaceState({}, "", clean);
      // Refetch so the button flips immediately
      fetchStatus();
    }
  }, [fetchStatus]);

  // ── Handlers ──────────────────────────────────────────────────────────
  const handleConnect = () => {
    const token = localStorage.getItem("auth_token") || "";
    window.location.href = `${API}/auth/google?token=${token}`;
  };

  const handleDisconnect = async () => {
    if (!window.confirm("Disconnect your Google Drive account?")) return;
    setChecking(true);
    try {
      await disconnectGoogleDrive();
      setConnected(false);
    } catch (err) {
      console.error("Disconnect failed:", err);
    } finally {
      setChecking(false);
    }
  };

  const handleNotificationClick = async (notif) => {
    if (!notif.read) {
      try {
        await markNotificationRead(notif._id);
        setNotifications(prev => prev.map(n => n._id === notif._id ? { ...n, read: true } : n));
      } catch (err) {
        console.error("Failed to mark as read", err);
      }
    }
    setShowNotifDropdown(false);

    if (notif.type === "module_assigned") {
      // Navigate to My Modules view; pass assignmentId for deep-link
      onNavigate("assignedModules", notif.assignmentId || null);
    } else {
      // Announcement — just navigate to dashboard (already dismissed by closing dropdown)
      // No navigation change for announcements
    }
  };

  // ── Drive button rendering ─────────────────────────────────────────────
  const DriveButton = () => {
    if (checking) {
      return (
        <div className="drive-chip drive-chip--checking">
          <span className="drive-chip__spinner" />
          <span>Checking…</span>
        </div>
      );
    }

    if (connected) {
      return (
        <div className="drive-chip-group">
          <div className="drive-chip drive-chip--connected">
            <span className="drive-chip__dot" />
            <span>Drive</span>
          </div>
          <button
            className="drive-disconnect-btn"
            onClick={handleDisconnect}
            title="Disconnect Google Drive"
          >
            Disconnect
          </button>
        </div>
      );
    }

    // ── Not connected ──
    return (
      <button
        className="btn drive-connect-btn"
        onClick={handleConnect}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
        Connect Drive
      </button>
    );
  };

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <header className="top-navbar">
      <div className="navbar-left">
        <h2 className="navbar-page-title">
          {rd.label} <span className="title-separator">/</span>{" "}
          <span className="title-current">{pageTitle}</span>
        </h2>
      </div>

      <div className="navbar-right">
        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="btn icon-btn"
          style={{
            borderRadius:    "50%",
            padding:         "8px",
            width:           "36px",
            height:          "36px",
            display:         "flex",
            alignItems:      "center",
            justifyContent:  "center",
            fontSize:        "1.2rem",
            transition:      "var(--transition)",
            background:      "transparent",
            border:          "1px solid var(--surface-border)",
          }}
          title={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
        >
          {theme === "light" ? "🌙" : "☀️"}
        </button>
        {/* Notifications */}
        <div style={{ position: "relative" }}>
          <button
            onClick={() => setShowNotifDropdown(!showNotifDropdown)}
            className="btn icon-btn"
            style={{
              borderRadius: "50%", padding: "8px", width: "36px", height: "36px",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: "1.2rem", background: "transparent", border: "1px solid var(--surface-border)", position: "relative"
            }}
          >
            🔔
            {unreadCount > 0 && (
              <span style={{
                position: "absolute", top: "-2px", right: "-2px", background: "#ef4444", color: "white",
                fontSize: "0.7rem", fontWeight: "bold", width: "16px", height: "16px", borderRadius: "50%",
                display: "flex", alignItems: "center", justifyContent: "center"
              }}>
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifDropdown && (
            <div style={{
              position: "absolute", top: "100%", right: 0, marginTop: "8px", width: "300px",
              background: "var(--bg-secondary)", border: "1px solid var(--surface-border)",
              borderRadius: "var(--radius-md)", boxShadow: "var(--shadow-lg)", zIndex: 50,
              maxHeight: "400px", overflowY: "auto"
            }}>
              <div style={{ padding: "12px", borderBottom: "1px solid var(--surface-border)", fontWeight: "600" }}>
                Notifications
              </div>
              {notifications.length === 0 ? (
                <div style={{ padding: "16px", textAlign: "center", color: "var(--text-muted)" }}>No notifications</div>
              ) : (
                notifications.map(notif => (
                  <div
                    key={notif._id}
                    onClick={() => handleNotificationClick(notif)}
                    style={{
                      padding: "12px", borderBottom: "1px solid var(--surface-border)", cursor: "pointer",
                      background: notif.read ? "transparent" : "rgba(59, 130, 246, 0.08)",
                      display: "flex", flexDirection: "column", gap: "4px",
                      transition: "background 0.15s"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ fontSize: "0.85rem" }}>
                        {notif.type === "module_assigned" ? "📬" : "📢"}
                      </span>
                      <span style={{ fontSize: "0.88rem", fontWeight: 600, color: "var(--text-primary)", flex: 1 }}>
                        {notif.title || (notif.type === "module_assigned" ? "New Module Assigned" : "Announcement")}
                      </span>
                      {!notif.read && (
                        <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#3b82f6", flexShrink: 0 }} />
                      )}
                    </div>
                    <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.4 }}>{notif.message}</span>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                      {new Date(notif.createdAt).toLocaleDateString("en-IN")}
                      {notif.type === "module_assigned" && (
                        <span style={{
                          marginLeft: "8px", padding: "1px 6px", borderRadius: "10px",
                          background: "rgba(59,130,246,0.15)", color: "#3b82f6", fontSize: "0.68rem"
                        }}>Module</span>
                      )}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <DriveButton />

        <ProfileDropdown user={user} onNavigate={onNavigate} onLogout={onLogout} />
      </div>
    </header>
  );
}

export default TopNavbar;
