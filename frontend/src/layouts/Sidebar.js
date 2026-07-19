import React, { useState, useCallback, memo } from "react";
import { motion, AnimatePresence } from "framer-motion";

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

// MENU items defined once at module scope — icon elements are stable references
const MENU = {
  super_admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "userManagement", icon: <UsersIcon />, label: "Manage Users" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
  university_admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "userManagement", icon: <UsersIcon />, label: "Manage Users" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
  institute_admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "userManagement", icon: <UsersIcon />, label: "Manage Users" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
  admin: [
    { view: "adminDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
  faculty: [
    { view: "facultyDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "assignedModules", icon: <MyModulesIcon />, label: "My Modules" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "excelManager", icon: <DatabaseIcon />, label: "Data Manager" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
  student: [
    { view: "studentDashboard", icon: <DashboardIcon />, label: "Dashboard" },
    { view: "aiCopilot", icon: <SparkleIcon />, label: "AI Copilot" },
    { view: "assignedModules", icon: <MyModulesIcon />, label: "My Modules" },
    { view: "moduleManager", icon: <FormIcon />, label: "Add New Module" },
    { view: "studentRecords", icon: <RecordsIcon />, label: "My Records" },
    { view: "userProfile", icon: <ProfileIcon />, label: "Profile" },
  ],
};

// ── Sidebar — memoized to prevent re-render when unrelated App state changes ──
const Sidebar = memo(function Sidebar({ role, currentView, setCurrentView, onLogout }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const items = MENU[role] || MENU.student;

  const navigate = useCallback((view) => {
    setCurrentView(view);
    setMobileOpen(false);
  }, [setCurrentView]);

  const toggleCollapse = useCallback(() => setCollapsed(v => !v), []);
  const toggleMobile   = useCallback(() => setMobileOpen(v => !v), []);
  const closeMobile    = useCallback(() => setMobileOpen(false), []);

  const sidebarVariants = {
    open: { width: "var(--sidebar-width)", transition: { type: "spring", stiffness: 300, damping: 30 } },
    closed: { width: "var(--sidebar-collapsed)", transition: { type: "spring", stiffness: 300, damping: 30 } }
  };

  const containerVariants = {
    show: { transition: { staggerChildren: 0.05 } },
    hidden: {}
  };

  const itemVariants = {
    hidden: { opacity: 0, x: -20 },
    show: { opacity: 1, x: 0, transition: { type: "spring", stiffness: 300, damping: 24 } }
  };

  return (
    <>
      <button className="sidebar-mobile-toggle" onClick={toggleMobile}>
        {mobileOpen ? "✕" : "☰"}
      </button>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="sidebar-overlay active" 
            onClick={closeMobile} 
          />
        )}
      </AnimatePresence>

      <motion.aside 
        variants={sidebarVariants}
        animate={collapsed ? "closed" : "open"}
        className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
      >
        {/* Brand */}
        <div className="sidebar-brand">
          <div className="brand-logo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
            </svg>
          </div>
          <AnimatePresence>
            {!collapsed && (
              <motion.span 
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: "auto" }}
                exit={{ opacity: 0, width: 0 }}
                className="brand-name"
                style={{ marginLeft: 12, overflow: "hidden" }}
              >
                Edu<span style={{ color: "#818cf8" }}>Nexus</span>
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* Nav */}
        <motion.nav 
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="sidebar-nav"
        >
          {!collapsed && <motion.div variants={itemVariants} className="sidebar-section-label">Navigation</motion.div>}
          {items.map((item, idx) => (
            <motion.button
              variants={itemVariants}
              whileHover={{ scale: 1.02, x: 5 }}
              whileTap={{ scale: 0.95 }}
              key={item.view}
              className={`sidebar-link ${currentView === item.view ? "active" : ""}`}
              onClick={() => navigate(item.view)}
              title={collapsed ? item.label : undefined}
            >
              <span className="link-icon">{item.icon}</span>
              <AnimatePresence>
                {!collapsed && (
                  <motion.span 
                    initial={{ opacity: 0 }} 
                    animate={{ opacity: 1 }} 
                    exit={{ opacity: 0 }} 
                    className="link-label"
                  >
                    {item.label}
                  </motion.span>
                )}
              </AnimatePresence>
              {!collapsed && currentView === item.view && (
                <motion.span layoutId="activeDot" className="sidebar-active-dot" />
              )}
            </motion.button>
          ))}
        </motion.nav>

        {/* Footer */}
        <div className="sidebar-footer">
          <motion.button 
            whileHover={{ scale: 1.02, x: 5 }}
            whileTap={{ scale: 0.95 }}
            className="sidebar-link" 
            onClick={toggleCollapse} 
            title={collapsed ? "Expand" : "Collapse"}
          >
            <span className="link-icon"><CollapseIcon collapsed={collapsed} /></span>
            <AnimatePresence>
              {!collapsed && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="link-label">Collapse</motion.span>}
            </AnimatePresence>
          </motion.button>
          <motion.button 
            whileHover={{ scale: 1.02, x: 5 }}
            whileTap={{ scale: 0.95 }}
            className="sidebar-link logout-link" 
            onClick={onLogout} 
            title="Logout"
          >
            <span className="link-icon"><LogoutIcon /></span>
            <AnimatePresence>
              {!collapsed && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="link-label">Logout</motion.span>}
            </AnimatePresence>
          </motion.button>
        </div>
      </motion.aside>
    </>
  );
});

export default Sidebar;
