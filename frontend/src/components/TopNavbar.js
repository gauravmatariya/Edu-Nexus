import React from "react";

const API_BASE_URL = process.env.REACT_APP_API_URL || "http://localhost:5000";

function TopNavbar({ user, isDriveAuthenticated, userProfile }) {
  const roleDisplay = {
    super_admin: { label: "Super Admin", color: "var(--role-super-admin)" },
    admin: { label: "Administrator", color: "var(--primary-indigo)" },
    faculty: { label: "Faculty Member", color: "#10b981" },
    student: { label: "Student", color: "#f59e0b" },
  };

  const rd = roleDisplay[user?.role] || { label: "User", color: "#64748b" };

  return (
    <header className="top-navbar">
      <div className="navbar-left">
        <h2 className="navbar-page-title">
          Dashboard <span className="title-separator">/</span> <span className="title-current">{rd.label}</span>
        </h2>
      </div>

      <div className="navbar-right">
        {isDriveAuthenticated ? (
          <div className="drive-status connected" title="Google Drive Connected">
            <span className="pulse-dot" />
            <span className="drive-text">{userProfile?.name || "Drive Active"}</span>
          </div>
        ) : (
          <button
            className="btn drive-connect-btn"
            onClick={() => window.location.href = `${API_BASE_URL}/auth/google`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '8px' }}>
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            Connect Cloud
          </button>
        )}

        <div className="navbar-user-profile">
          <div className="user-info">
            <span className="user-name">{user?.displayName || user?.username || "User"}</span>
            <span className="user-role" style={{ color: rd.color }}>{rd.label}</span>
          </div>
          <div className="user-avatar">
            {user?.displayName ? user.displayName.charAt(0).toUpperCase() : user?.username?.charAt(0).toUpperCase() || "U"}
          </div>
        </div>
      </div>
    </header>
  );
}

export default TopNavbar;
