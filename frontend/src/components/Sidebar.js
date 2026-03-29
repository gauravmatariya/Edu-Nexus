import React, { useState } from "react";
import { NavLink } from "react-router-dom";

const MENU_CONFIG = {
  super_admin: [
    { path: "/admin", icon: <DashboardIcon />, label: "Dashboard", end: true },
    { path: "/admin/add-form", icon: <PlusIcon />, label: "Add New Form" },
    { path: "/admin/users", icon: <UsersIcon />, label: "Manage Users" },
    { path: "/admin/data", icon: <DatabaseIcon />, label: "Excel Manager" },
  ],
  admin: [
    { path: "/admin", icon: <DashboardIcon />, label: "Dashboard", end: true },
    { path: "/admin/add-form", icon: <PlusIcon />, label: "Add New Form" },
    { path: "/admin/data", icon: <DatabaseIcon />, label: "Excel Manager" },
  ],
  faculty: [
    { path: "/faculty", icon: <DashboardIcon />, label: "Dashboard", end: true },
    { path: "/faculty/add-form", icon: <PlusIcon />, label: "Add New Form" },
    { path: "/faculty/data", icon: <DatabaseIcon />, label: "My Data" },
  ],
  student: [
    { path: "/student", icon: <DashboardIcon />, label: "Dashboard", end: true },
    { path: "/student/records", icon: <DatabaseIcon />, label: "My Records" },
  ],
};

// --- SVG Icons ---
function DashboardIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function DatabaseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function Sidebar({ role, onLogout }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const items = MENU_CONFIG[role] || [];

  return (
    <>
      <button className="sidebar-mobile-toggle" onClick={() => setMobileOpen(v => !v)}>
        {mobileOpen ? <span>✕</span> : <span>☰</span>}
      </button>

      {mobileOpen && <div className="sidebar-overlay" onClick={() => setMobileOpen(false)} />}

      <aside className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-logo">📊</div>
          {!collapsed && <span className="brand-name">AcademicPortal</span>}
        </div>

        <nav className="sidebar-nav">
          {items.map(item => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
              onClick={() => setMobileOpen(false)}
            >
              <span className="link-icon">{item.icon}</span>
              {!collapsed && <span className="link-label">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="sidebar-link collapse-toggle" onClick={() => setCollapsed(!collapsed)}>
            <span className="link-icon">{collapsed ? "→" : "←"}</span>
            {!collapsed && <span className="link-label">Collapse</span>}
          </button>
          
          <button className="sidebar-link logout-link" onClick={onLogout}>
            <span className="link-icon"><LogoutIcon /></span>
            {!collapsed && <span className="link-label">Logout</span>}
          </button>
        </div>
      </aside>
    </>
  );
}

export default Sidebar;
