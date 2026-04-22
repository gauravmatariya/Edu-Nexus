import React, { useState } from "react";

// ── SVG Icons ──
function DashboardIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>);
}

function UsersIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>);
}
function DatabaseIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>);
}
function LogoutIcon() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>);
}
function CollapseIcon({ collapsed }) {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.3s'}}><polyline points="15 18 9 12 15 6"/></svg>);
}

function FormIcon() {
  return (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>);
}


const MENU = {
  super_admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "userManagement", icon: <UsersIcon />, label: "Manage Users" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
  ],
  admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
  ],
  faculty: [
    { view: "facultyDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
  ],
  student: [
    { view: "studentDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "studentRecords", icon: <DatabaseIcon />, label: "My Records" },
  ],
};

function Sidebar({ role, currentView, setCurrentView, onLogout }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const items = MENU[role] || MENU.student;

  const navigate = (view) => {
    setCurrentView(view);
    setMobileOpen(false);
  };

  return (
    <>
      <button className="sidebar-mobile-toggle" onClick={() => setMobileOpen(v => !v)}>
        {mobileOpen ? "✕" : "☰"}
      </button>

      {mobileOpen && <div className="sidebar-overlay active" onClick={() => setMobileOpen(false)} />}

      <aside className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-logo">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
            </svg>
          </div>
          {!collapsed && <span className="brand-name">Edu<span style={{color: "var(--primary-light, #60a5fa)"}}>Nexus</span></span>}
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">{!collapsed && "Navigation"}</div>
          {items.map(item => (
            <button
              key={item.view}
              className={`sidebar-link ${currentView === item.view ? "active" : ""}`}
              onClick={() => navigate(item.view)}
            >
              <span className="link-icon">{item.icon}</span>
              {!collapsed && <span className="link-label">{item.label}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="sidebar-link" onClick={() => setCollapsed(!collapsed)}>
            <span className="link-icon"><CollapseIcon collapsed={collapsed} /></span>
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
