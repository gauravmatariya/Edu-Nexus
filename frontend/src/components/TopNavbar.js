import React from "react";
import ProfileDropdown from "./ProfileDropdown";
import { useTheme } from "../context/ThemeContext";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";

const VIEW_TITLES = {
  adminDashboard: "Dashboard",
  facultyDashboard: "Dashboard",
  studentDashboard: "Dashboard",
  userManagement: "Manage Users",
  excelManager: "Excel Manager",
  moduleManager: "Add New Module",
  addData: "Add Data",
  studentRecords: "My Records",
  facultyData: "Faculty Data",
  userProfile: "My Profile",
};

const ROLE_DISPLAY = {
  super_admin: { label: "Super Admin", color: "#f87171" },
  admin: { label: "Administrator", color: "#a5b4fc" },
  faculty: { label: "Faculty", color: "#6ee7b7" },
  student: { label: "Student", color: "#fcd34d" },
};

function TopNavbar({ user, isDriveConnected, driveUserName, currentView, onNavigate, onLogout }) {
  const rd = ROLE_DISPLAY[user?.role] || { label: "User", color: "#94a3b8" };
  const pageTitle = VIEW_TITLES[currentView] || "Portal";
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="top-navbar">
      <div className="navbar-left">
        <h2 className="navbar-page-title">
          {rd.label} <span className="title-separator">/</span>{" "}
          <span className="title-current">{pageTitle}</span>
        </h2>
      </div>

      <div className="navbar-right">
        <button 
          onClick={toggleTheme} 
          className="btn icon-btn" 
          style={{ borderRadius: "50%", padding: "8px", width: "36px", height: "36px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.2rem", transition: "var(--transition)", background: "transparent", border: "1px solid var(--surface-border)" }}
          title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
        >
          {theme === 'light' ? '🌙' : '☀️'}
        </button>

        {isDriveConnected ? (
          <div className="drive-status" title="Google Drive Connected">
            <span className="pulse-dot" />
            <span className="drive-text">{driveUserName || "Drive Active"}</span>
          </div>
        ) : (
          <button
            className="btn drive-connect-btn"
            onClick={() => (window.location.href = `${API}/auth/google`)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:4}}>
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
            </svg>
            Connect Cloud
          </button>
        )}

        {/* Profile Dropdown (replaces static avatar) */}
        <ProfileDropdown user={user} onNavigate={onNavigate} onLogout={onLogout} />
      </div>
    </header>
  );
}

export default TopNavbar;

