import React from "react";
import { checkDriveStatus, getDriveUserProfile } from "../../lib/api";

// Role display metadata
const ROLE_META = {
  super_admin: { label: "Super Admin", icon: "🛡️" },
  admin:       { label: "Admin",       icon: "🛡️" },
  faculty:     { label: "Faculty",     icon: "👩‍🏫" },
  student:     { label: "Student",     icon: "🎓" },
};

/**
 * AppHeader — top navigation bar.
 *
 * Props:
 *  loggedInUser      - { role, username, displayName } | null
 *  isDriveConnected  - boolean
 *  driveUserName     - string | null (Google profile name)
 *  currentView       - current view key string
 *  onLogout          - () => void
 *  onManageUsers     - () => void  (toggles userManagement view)
 *  onConnectDrive    - () => void
 */
function AppHeader({
  loggedInUser,
  isDriveConnected,
  driveUserName,
  currentView,
  onLogout,
  onManageUsers,
  onConnectDrive,
}) {
  const roleInfo =
    ROLE_META[loggedInUser?.role] || {
      label: loggedInUser?.role || "User",
      icon: "👤",
    };

  const isAdmin =
    loggedInUser?.role === "super_admin" || loggedInUser?.role === "admin";

  return (
    <header className="app-header">
      <div className="header-content">
        {/* Brand */}
        <div className="logo-group">
          <div className="logo-icon">📊</div>
          <div>
            <h1>Academic Data Portal</h1>
            <p>University Data Management</p>
          </div>
        </div>

        {/* Actions */}
        <div className="header-actions">
          <div className="header-user-group">
            {/* Role badge */}
            {loggedInUser && (
              <span className={`role-badge ${loggedInUser.role}`}>
                {roleInfo.icon} {loggedInUser.displayName || roleInfo.label}
              </span>
            )}

            {/* Google Drive chip */}
            {isDriveConnected ? (
              <div
                className="drive-chip connected"
                title="Connected to Google Drive & Sheets"
              >
                <div className="status-dot" />
                <span>{driveUserName || "Connected"}</span>
              </div>
            ) : (
              <button
                className="btn primary-btn small-btn glass"
                onClick={onConnectDrive}
              >
                Connect Drive / Sheets
              </button>
            )}

            {/* Manage Users (Admin only) */}
            {isAdmin && (
              <button
                className={`btn manage-users-btn ${
                  currentView === "userManagement" ? "active" : ""
                }`}
                onClick={onManageUsers}
              >
                <span className="mu-icon">👥</span> Manage Users
              </button>
            )}

            {/* Logout */}
            <button className="logout-btn" onClick={onLogout} title="Sign out">
              ⏏ Logout
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

export default AppHeader;
