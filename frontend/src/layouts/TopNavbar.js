import React, { useState, useEffect, useCallback, memo } from "react";
import ProfileDropdown from "../components/ProfileDropdown";
import { useTheme } from "../contexts/ThemeContext";
import { useIntelligence } from "../contexts/IntelligenceContext";
import { checkGoogleStatus, disconnectGoogleDrive, fetchNotifications, markNotificationRead } from "../services/api";
import AIAssistPanel from "../components/ai/AIAssistPanel";

const API = process.env.REACT_APP_API_URL;

// ── DriveButton — module-level component to avoid re-creation on every render ──
const DriveButton = memo(function DriveButton({ checking, connected, onConnect, onDisconnect }) {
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
          onClick={onDisconnect}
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
      onClick={onConnect}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </svg>
      Connect Drive
    </button>
  );
});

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
  /* Lifecycle pages */
  documentVault:          "Document Vault",
  exportCenter:           "Export Center",
  archivalConsole:        "Archival Console",
  auditTrail:             "Audit Trail",
  institutionalIntelligence: "Institutional Intelligence",
  aiCopilot:              "AI Copilot",
  institutionOnboarding:  "Institution Setup",
  queueDashboard:         "Processing Queue",
};

const ROLE_DISPLAY = {
  super_admin:      { label: "Super Admin",      color: "var(--color-error)" },
  university_admin: { label: "University Admin", color: "var(--color-accent-pink)" },
  institute_admin:  { label: "Institute Admin",  color: "var(--color-accent-purple)" },
  admin:            { label: "Administrator",    color: "var(--color-accent-blue)" },
  faculty:          { label: "Faculty",          color: "var(--color-success)" },
  student:          { label: "Student",          color: "var(--color-warning)" },
};

// ── Relative time helper ──
function timeAgo(dateStr) {
  if (!dateStr) return "";
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.max(0, now - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const TopNavbar = memo(function TopNavbar({ user, currentView, onNavigate, onLogout }) {
  const rd        = ROLE_DISPLAY[user?.role] || { label: "User", color: "#94a3b8" };
  const pageTitle = VIEW_TITLES[currentView] || "Portal";
  const { theme, toggleTheme, isDark } = useTheme();
  const { toggleChat } = useIntelligence();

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
  const handleConnect = useCallback(() => {
    const token = localStorage.getItem("auth_token") || "";
    window.location.href = `${API}/auth/google?token=${token}`;
  }, []);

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
      // Batch notification (new): use batchId for deep-link
      if (notif.batchId) {
        onNavigate("assignedModules", null, notif.batchId);
      } else {
        // Legacy individual module notification: use assignmentId
        onNavigate("assignedModules", notif.assignmentId || null, null);
      }
    } else {
      // Announcement — just navigate to dashboard
    }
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
        {/* AI Assist Panel (moved from floating bottom-right) */}
        <AIAssistPanel currentView={currentView} user={user} />

        {/* AI Chat Toggle */}
        <button
          onClick={toggleChat}
          className="notif-bell-btn theme-toggle"
          title="Open AI Copilot"
          aria-label="Toggle AI Chat"
        >
          ✨
        </button>

        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="notif-bell-btn theme-toggle"
          title={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
        >
          {theme === "light" ? "🌙" : "☀️"}
        </button>
        {/* ── Notifications — Premium Center ── */}
        <div className="notif-bell-wrap">
          <button
            onClick={() => setShowNotifDropdown(!showNotifDropdown)}
            className={`notif-bell-btn notif-btn${unreadCount > 0 ? " has-unread" : ""}`}
            title="Notifications"
            aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
          >
            🔔
            {unreadCount > 0 && (
              <span className="notif-bell-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>
            )}
          </button>

          {showNotifDropdown && (
            <>
              <div className="notif-overlay" onClick={() => setShowNotifDropdown(false)} />
              <div className="notif-dropdown notif-panel">
                {/* Header */}
                <div className="notif-dropdown-header">
                  <div className="notif-dropdown-title">
                    <h3>Notifications</h3>
                    {unreadCount > 0 && (
                      <span className="notif-dropdown-count">{unreadCount} new</span>
                    )}
                  </div>
                </div>

                {/* Body */}
                <div className="notif-dropdown-body">
                  {notifications.length === 0 ? (
                    <div className="notif-empty">
                      <div className="notif-empty-icon">🔔</div>
                      <h4>All caught up!</h4>
                      <p>No notifications yet. We'll let you know when something arrives.</p>
                    </div>
                  ) : (
                    notifications.map(notif => {
                      const isBatch = notif.type === "module_assigned" && notif.batchId;
                      const isModule = notif.type === "module_assigned" && !notif.batchId;
                      const iconType = isBatch ? "type-batch" : isModule ? "type-module" : "type-announcement";
                      const icon = isBatch ? "📦" : isModule ? "📬" : "📢";
                      const badgeClass = isBatch ? "badge-batch" : isModule ? "badge-module" : "badge-announcement";
                      const badgeLabel = isBatch ? "Bundle" : isModule ? "Module" : "Notice";

                      return (
                        <div
                          key={notif._id}
                          className={`notif-card${notif.read ? "" : " unread"}`}
                          onClick={() => handleNotificationClick(notif)}
                        >
                          <div className={`notif-card-icon ${iconType}`}>
                            {icon}
                            {!notif.read && <span className="notif-unread-dot" />}
                          </div>
                          <div className="notif-card-content">
                            <div className="notif-card-title">
                              {notif.title || (isModule ? "New Module Assigned" : isBatch ? "Module Bundle" : "Announcement")}
                            </div>
                            <div className="notif-card-message">{notif.message}</div>
                            <div className="notif-card-meta">
                              <span className="notif-card-time">{timeAgo(notif.createdAt)}</span>
                              <span className={`notif-card-badge ${badgeClass}`}>{badgeLabel}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Footer */}
                {notifications.length > 0 && (
                  <div className="notif-dropdown-footer">
                    <button className="notif-dropdown-action" onClick={() => setShowNotifDropdown(false)}>
                      Close
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <DriveButton checking={checking} connected={connected} onConnect={handleConnect} onDisconnect={handleDisconnect} />

        <ProfileDropdown user={user} onNavigate={onNavigate} onLogout={onLogout} />
      </div>
    </header>
  );
});

export default TopNavbar;
