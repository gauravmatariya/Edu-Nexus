import React, { useState, useCallback, useRef, memo } from "react";

// ⚡ NavItem is defined at MODULE scope (not inside Sidebar)
// This prevents React from treating it as a new component type on every render,
// which would cause full unmount/remount of every nav item on each Sidebar render.
const NavItem = memo(function NavItem({ item, idx, currentView, collapsed, navigate }) {
  return (
    <button
      className={`sidebar-link ${currentView === item.view ? 'active' : ''}`}
      onClick={() => navigate(item.view)}
      style={{ animationDelay: `${idx * 0.03}s` }}
      title={collapsed ? item.label : undefined}
      aria-current={currentView === item.view ? 'page' : undefined}
      tabIndex={0}
    >
      <span className="link-icon">{item.icon}</span>
      {!collapsed && <span className="link-label">{item.label}</span>}
      {!collapsed && currentView === item.view && (
        <span className="sidebar-active-dot" aria-hidden="true" />
      )}
    </button>
  );
});


// ── Premium Colored SVG Icons — defined once at module scope (never re-created) ──
function DashboardIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#6366f1,#818cf8)", "--icon-glow": "rgba(99,102,241,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
        <rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>
      </svg>
    </span>
  );
}
function UsersIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#3b82f6,#60a5fa)", "--icon-glow": "rgba(59,130,246,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
        <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
      </svg>
    </span>
  );
}
function DatabaseIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#8b5cf6,#a78bfa)", "--icon-glow": "rgba(139,92,246,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="12" cy="5" rx="9" ry="3"/>
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
      </svg>
    </span>
  );
}
function LogoutIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/>
      <line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  );
}
function CollapseIcon({ collapsed }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{transform: collapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.25s ease'}}>
      <polyline points="15 18 9 12 15 6"/>
    </svg>
  );
}
function FormIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#10b981,#34d399)", "--icon-glow": "rgba(16,185,129,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>
      </svg>
    </span>
  );
}
function ProfileIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#f59e0b,#fbbf24)", "--icon-glow": "rgba(245,158,11,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 1 0-16 0"/>
      </svg>
    </span>
  );
}
function MyModulesIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#06b6d4,#22d3ee)", "--icon-glow": "rgba(6,182,212,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 6h16M4 10h16M4 14h10M4 18h6"/>
        <rect x="14" y="13" width="8" height="8" rx="1.5"/>
        <path d="M17 16h2M17 18h2"/>
      </svg>
    </span>
  );
}
function RecordsIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#ec4899,#f472b6)", "--icon-glow": "rgba(236,72,153,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
        <rect x="9" y="3" width="6" height="4" rx="1"/>
        <path d="M9 12h6M9 16h4"/>
      </svg>
    </span>
  );
}
function SparkleIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#8b5cf6,#c084fc)", "--icon-glow": "rgba(139,92,246,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/>
      </svg>
    </span>
  );
}
function IntelligenceIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#6366f1,#a78bfa)", "--icon-glow": "rgba(99,102,241,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3v18h18"/>
        <path d="M7 16l4-4 4 4 4-6"/>
        <circle cx="7" cy="16" r="1.5" fill="currentColor" stroke="none"/>
        <circle cx="11" cy="12" r="1.5" fill="currentColor" stroke="none"/>
        <circle cx="15" cy="16" r="1.5" fill="currentColor" stroke="none"/>
        <circle cx="19" cy="10" r="1.5" fill="currentColor" stroke="none"/>
      </svg>
    </span>
  );
}
function VaultIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#6366f1,#a78bfa)", "--icon-glow": "rgba(99,102,241,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2"/>
        <circle cx="12" cy="12" r="3"/>
        <path d="M12 9v-2M12 17v-2M9 12H7M17 12h-2"/>
      </svg>
    </span>
  );
}
function ExportIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#059669,#34d399)", "--icon-glow": "rgba(5,150,105,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="17 8 12 3 7 8"/>
        <line x1="12" y1="3" x2="12" y2="15"/>
      </svg>
    </span>
  );
}
function ArchiveIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#f97316,#fb923c)", "--icon-glow": "rgba(249,115,22,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="21 8 21 21 3 21 3 8"/>
        <rect x="1" y="3" width="22" height="5" rx="1"/>
        <line x1="10" y1="12" x2="14" y2="12"/>
      </svg>
    </span>
  );
}
function AuditIcon() {
  return (
    <span className="sidebar-icon-pill" style={{"--icon-grad": "linear-gradient(135deg,#38bdf8,#818cf8)", "--icon-glow": "rgba(56,189,248,0.35)"}}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 17l-5-5 1.5-1.5L11 14l7.5-7.5L20 8z"/>
        <path d="M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z"/>
      </svg>
    </span>
  );
}

/* ── Grouped menu structure for admin roles ── */
const ADMIN_MENU_GROUPS = [
  {
    label: "Core",
    items: [
      { view: "adminDashboard",          icon: <DashboardIcon />,    label: "Dashboard" },
      { view: "institutionalIntelligence",icon: <IntelligenceIcon />, label: "Intelligence" },
      { view: "aiCopilot",               icon: <SparkleIcon />,      label: "AI Copilot" },
    ],
  },
  {
    label: "Content",
    items: [
      { view: "moduleManager",  icon: <FormIcon />,     label: "Add New Module" },
      { view: "userManagement", icon: <UsersIcon />,    label: "Manage Users" },
      { view: "excelManager",   icon: <DatabaseIcon />, label: "Data Manager" },
    ],
  },
  {
    label: "Lifecycle",
    items: [
      { view: "documentVault",   icon: <VaultIcon />,   label: "Document Vault" },
      { view: "exportCenter",    icon: <ExportIcon />,  label: "Export Center" },
      { view: "archivalConsole", icon: <ArchiveIcon />, label: "Archival" },
      { view: "auditTrail",      icon: <AuditIcon />,   label: "Audit Trail" },
    ],
  },
  {
    label: "Account",
    items: [
      { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
    ],
  },
];

/* Flatten groups into a flat list for roles that don't use grouping */
const flattenGroups = (groups) => groups.flatMap(g => g.items);
const ADMIN_MENU_FLAT = flattenGroups(ADMIN_MENU_GROUPS);

const MENU = {
  super_admin:       ADMIN_MENU_FLAT,
  __grouped_super_admin: ADMIN_MENU_GROUPS,
  university_admin: ADMIN_MENU_FLAT,
  __grouped_university_admin: ADMIN_MENU_GROUPS,
  institute_admin: ADMIN_MENU_FLAT,
  __grouped_institute_admin: ADMIN_MENU_GROUPS,
  admin: ADMIN_MENU_FLAT,
  __grouped_admin: ADMIN_MENU_GROUPS,
  faculty: [
    { view: "facultyDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot",        icon: <SparkleIcon />,   label: "AI Copilot" },
    { view: "assignedModules",  icon: <MyModulesIcon />, label: "My Modules" },
    { view: "moduleManager",    icon: <FormIcon />,      label: "Add New Module" },
    { view: "excelManager",     icon: <DatabaseIcon />,  label: "Data Manager" },
    { view: "exportCenter",     icon: <ExportIcon />,    label: "Export" },
    { view: "userProfile",      icon: <ProfileIcon />,   label: "Profile" },
  ],
  student: [
    { view: "studentDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot",        icon: <SparkleIcon />,   label: "AI Copilot" },
    { view: "assignedModules",  icon: <MyModulesIcon />, label: "My Modules" },
    { view: "moduleManager",    icon: <FormIcon />,      label: "Add New Module" },
    { view: "studentRecords",   icon: <RecordsIcon />,   label: "My Records" },
    { view: "userProfile",      icon: <ProfileIcon />,   label: "Profile" },
  ],
};

// ── Admin roles that use grouped menu ──
const GROUPED_ROLES = new Set(['super_admin','university_admin','institute_admin','admin']);

// ── Sidebar — memoized to prevent re-render when unrelated App state changes ──
const Sidebar = memo(function Sidebar({ role, currentView, setCurrentView, onLogout }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef(null);

  /* Flat items for keyboard nav */
  const flatItems = GROUPED_ROLES.has(role)
    ? ADMIN_MENU_FLAT
    : (MENU[role] || MENU.student);

  /* Groups for grouped roles */
  const groups = GROUPED_ROLES.has(role)
    ? (MENU[`__grouped_${role}`] || ADMIN_MENU_GROUPS)
    : null;

  const navigate = useCallback((view) => {
    setCurrentView(view);
    setMobileOpen(false);
  }, [setCurrentView]);

  const toggleCollapse = useCallback(() => setCollapsed(v => !v), []);
  const toggleMobile   = useCallback(() => setMobileOpen(v => !v), []);
  const closeMobile    = useCallback(() => setMobileOpen(false), []);

  /* ── Keyboard navigation (arrow keys) ── */
  const handleKeyDown = useCallback((e) => {
    if (!navRef.current) return;
    const btns = Array.from(navRef.current.querySelectorAll('.sidebar-link:not(.logout-link):not([disabled])'));
    const idx   = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(idx + 1) % btns.length]?.focus(); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); btns[(idx - 1 + btns.length) % btns.length]?.focus(); }
    if (e.key === 'Home')      { e.preventDefault(); btns[0]?.focus(); }
    if (e.key === 'End')       { e.preventDefault(); btns[btns.length - 1]?.focus(); }
  }, []);

  return (
    <>
      <button
        className="sidebar-mobile-toggle"
        onClick={toggleMobile}
        aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={mobileOpen}
      >
        {mobileOpen ? '✕' : '☰'}
      </button>

      {mobileOpen && <div className="sidebar-overlay active" onClick={closeMobile} aria-hidden="true" />}

      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label="Main navigation"
      >
        {/* Brand */}
        <div className="sidebar-brand">
          <div className="brand-logo" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
            </svg>
          </div>
          {!collapsed && (
            <span className="brand-name">
              Edu<span style={{ color: 'var(--color-accent-indigo)' }}>Nexus</span>
            </span>
          )}
        </div>

        {/* Nav */}
        <nav
          className="sidebar-nav"
          ref={navRef}
          onKeyDown={handleKeyDown}
          aria-label="App navigation"
          role="navigation"
        >
          {/* Grouped layout for admin roles */}
          {groups && !collapsed ? (
            groups.map((group, gi) => (
              <div key={gi} className="sidebar-group">
                <div className="sidebar-section-label">{group.label}</div>
                {group.items.map((item, ii) => (
                  <NavItem key={item.view} item={item} idx={gi * 10 + ii} currentView={currentView} collapsed={collapsed} navigate={navigate} />
                ))}
              </div>
            ))
          ) : (
            /* Flat layout (collapsed or non-admin roles) */
            <>
              {!collapsed && !groups && <div className="sidebar-section-label">Navigation</div>}
              {flatItems.map((item, idx) => (
                <NavItem key={item.view} item={item} idx={idx} currentView={currentView} collapsed={collapsed} navigate={navigate} />
              ))}
            </>
          )}
        </nav>

        {/* Footer */}
        <div className="sidebar-footer">
          <button
            className="sidebar-link"
            onClick={toggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <span className="link-icon"><CollapseIcon collapsed={collapsed} /></span>
            {!collapsed && <span className="link-label">Collapse</span>}
          </button>
          <button
            className="sidebar-link logout-link"
            onClick={onLogout}
            title="Logout"
            aria-label="Logout"
          >
            <span className="link-icon"><LogoutIcon /></span>
            {!collapsed && <span className="link-label">Logout</span>}
          </button>
        </div>
      </aside>
    </>
  );
});

export default Sidebar;
