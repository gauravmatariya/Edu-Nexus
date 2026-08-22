/**
 * App.js — application root.
 *
 * Responsibilities:
 *  1. Auth gate — render LoginPage if the user is not logged in.
 *  2. Google Drive status check on mount.
 *  3. Sidebar + TopNavbar layout with role-based view routing.
 *  4. Fetch and own the storedData state (passed down as props).
 */

import React, { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import { AnimatePresence, motion } from "framer-motion";
import "./styles/App.css";
import "./styles/mobile-responsive.css";

// Layout
import Sidebar from "./layouts/Sidebar";
import TopNavbar from "./layouts/TopNavbar";

// Auth
import LoginPage from "./pages/auth/LoginPage";

// Common
import Toast from "./components/common/Toast";
import Modal from "./components/common/Modal";
import GlobalAIChat from "./components/common/GlobalAIChat";
import AIChatFAB from "./components/ai/AIChatFAB";
// Hooks
import useAuth  from "./hooks/useAuth";
import useToast from "./hooks/useToast";
import { useSSE } from "./hooks/useSSE"; // Phase 4: Real-time sync
import { useIntelligence } from "./contexts/IntelligenceContext"; // Step 2: page context sync

// API
import {
  checkDriveStatus,
  getDriveUserProfile,
} from "./services/api";

// Dashboard (Lazy loaded)
const ExcelManager    = React.lazy(() => import("./components/dashboard/ExcelManager"));
const AddDataForm     = React.lazy(() => import("./components/dashboard/AddDataForm"));
const ModuleManager   = React.lazy(() => import("./components/dashboard/ModuleManager"));
const UserProfile     = React.lazy(() => import("./components/dashboard/UserProfile"));

// Dashboards (Role-based, Lazy loaded)
const AdminDashboard = React.lazy(() => import("./pages/admin/AdminDashboard"));
const FacultyDashboard = React.lazy(() => import("./pages/faculty/FacultyDashboard"));
const StudentDashboard = React.lazy(() => import("./pages/student/StudentDashboard"));

// Role Logic Views (Lazy loaded)
const FacultyData = React.lazy(() => import("./pages/faculty/FacultyData"));
const StudentRecords = React.lazy(() => import("./pages/student/StudentRecords"));

// Admin (Lazy loaded)
const UserManagement = React.lazy(() => import("./components/admin/UserManagement"));

// Assigned Modules (Lazy loaded)
const AssignedModulesView = React.lazy(() => import("./components/dashboard/AssignedModulesView"));

// Queue Dashboard (Lazy loaded)
const QueueDashboard = React.lazy(() => import("./components/dashboard/QueueDashboard"));

// Enterprise AI Copilot (Lazy loaded)
const EnterpriseAIView = React.lazy(() => import("./pages/ai/EnterpriseAIView"));

// Institutional Intelligence Dashboard (Lazy loaded)
const InstitutionalIntelligence = React.lazy(() => import("./pages/analytics/InstitutionalIntelligence"));

// ── Enterprise Document Lifecycle Management (Lazy loaded) ─────────────────────
const DocumentVault    = React.lazy(() => import("./pages/admin/DocumentVault"));
const ExportCenter     = React.lazy(() => import("./pages/admin/ExportCenter"));
const ArchivalConsole  = React.lazy(() => import("./pages/admin/ArchivalConsole"));
const AuditTrailViewer = React.lazy(() => import("./pages/admin/AuditTrailViewer"));

function getDefaultView(role) {
  if (role === "super_admin" || role === "admin" || role === "university_admin" || role === "institute_admin") return "adminDashboard";
  if (role === "faculty") return "facultyDashboard";
  if (role === "student") return "studentDashboard";
  return "excelManager";
}

const ALLOWED_VIEWS = {
  super_admin: ["adminDashboard", "userManagement", "excelManager", "addData", "moduleManager", "userProfile", "assignedModules", "queueDashboard", "aiCopilot", "institutionalIntelligence", "documentVault", "exportCenter", "archivalConsole", "auditTrail"],
  university_admin: ["adminDashboard", "userManagement", "excelManager", "addData", "moduleManager", "userProfile", "assignedModules", "queueDashboard", "aiCopilot", "institutionalIntelligence", "documentVault", "exportCenter", "archivalConsole", "auditTrail"],
  institute_admin: ["adminDashboard", "userManagement", "excelManager", "addData", "moduleManager", "userProfile", "assignedModules", "queueDashboard", "aiCopilot", "institutionalIntelligence", "documentVault", "exportCenter", "archivalConsole", "auditTrail"],
  admin:       ["adminDashboard", "userManagement", "excelManager", "addData", "moduleManager", "userProfile", "assignedModules", "queueDashboard", "aiCopilot", "institutionalIntelligence", "documentVault", "exportCenter", "auditTrail"],
  faculty:     ["facultyDashboard", "facultyData", "excelManager", "addData", "moduleManager", "userProfile", "assignedModules", "aiCopilot", "exportCenter"],
  student:     ["studentDashboard", "studentRecords", "moduleManager", "userProfile", "assignedModules", "aiCopilot"],
};

function App() {
  const { isLoggedIn, loggedInUser, logout, loading } = useAuth();
  const { toast, showToast } = useToast();
  // Phase 4: SSE real-time sync — mount at root so all views receive live events
  useSSE();
  // Step 2: page context sync for Copilot
  const { updatePage } = useIntelligence();

  // ── View routing ────────────────────────────────────────────────────────
  const [currentView, setCurrentView] = useState("adminDashboard");
  // selectedAssignmentId — used for deep-linking from notification clicks to a specific assigned module
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(null);
  // selectedBatchId — used for deep-linking from batch notification clicks
  const [selectedBatchId, setSelectedBatchId] = useState(null);

  // ── Stored activity data ────────────────────────────────────────────────
  // ── File name for exporting ────────────────────────────────────────────
  const [activeFileName,      setActiveFileName]      = useState("");
  const [showFileNamePrompt,  setShowFileNamePrompt]  = useState(false);
  const [newFileName,         setNewFileName]         = useState("");

  // ── Google Drive ──────────────────────────────────────────────────────
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [driveUserName,    setDriveUserName]    = useState(null);

  // ── Set default view when user logs in ──────────────────────────────────
  useEffect(() => {
    if (isLoggedIn && loggedInUser?.role) {
      setCurrentView(getDefaultView(loggedInUser.role));
    }
  }, [isLoggedIn, loggedInUser?.role]);

  // Step 2: Sync currentView into IntelligenceContext so Copilot knows current page
  useEffect(() => {
    if (updatePage && currentView) {
      // VIEW_TITLES is defined in TopNavbar but we mirror the key map here
      const VIEW_LABELS = {
        adminDashboard: "Dashboard", facultyDashboard: "Dashboard", studentDashboard: "Dashboard",
        userManagement: "Manage Users", excelManager: "Data Manager", moduleManager: "Add New Module",
        addData: "Add Data", studentRecords: "My Records", facultyData: "Faculty Data",
        userProfile: "My Profile", assignedModules: "My Modules", queueDashboard: "Processing Queue",
        aiCopilot: "AI Copilot", institutionalIntelligence: "Institutional Intelligence",
        documentVault: "Document Vault", exportCenter: "Export Center",
        archivalConsole: "Archival Console", auditTrail: "Audit Trail",
      };
      updatePage(currentView, VIEW_LABELS[currentView] || currentView);
    }
  }, [currentView, updatePage]);

  // ── Protected view enforcement ────────────────────────────────────────
  const safeSetCurrentView = useCallback((view, assignmentId = null, batchId = null) => {
    const role = loggedInUser?.role;
    const allowed = ALLOWED_VIEWS[role] || [];
    if (allowed.includes(view)) {
      setCurrentView(view);
      if (view === "assignedModules") {
        setSelectedAssignmentId(assignmentId || null);
        setSelectedBatchId(batchId || null);
      } else if (assignmentId) {
        setSelectedAssignmentId(assignmentId);
      }
    } else {
      setCurrentView(getDefaultView(role));
    }
  }, [loggedInUser?.role]);

  // ── Data fetching ─────────────────────────────────────────────────────
  const checkDrive = useCallback(async () => {
    try {
      const status = await checkDriveStatus();
      setIsDriveConnected(status.authenticated);
      if (status.authenticated) {
        const profile = await getDriveUserProfile();
        setDriveUserName(profile?.name || null);
      }
    } catch (err) {
      console.error("Drive status check failed", err);
      showToast?.("Failed to check Google Drive status", "warning");
    }
  }, [showToast]);

  useEffect(() => {
    if (isLoggedIn) {
      checkDrive();
      }
  }, [isLoggedIn, checkDrive]);

  // ── Handlers — memoized (must be before any early returns) ──────────
  const openAddDataFlow = useCallback(() => {
    setNewFileName("");
    setShowFileNamePrompt(true);
  }, []);

  const confirmFileName = useCallback(() => {
    if (!newFileName.trim()) return;
    setActiveFileName(newFileName.trim());
    setShowFileNamePrompt(false);
    safeSetCurrentView("addData");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [newFileName, safeSetCurrentView]);

  // ── Get the back-navigation target for sub-views ──────────────────────
  const getDashboardView = useCallback(() => {
    const r = loggedInUser?.role;
    if (r === "super_admin" || r === "admin" || r === "university_admin" || r === "institute_admin") return "adminDashboard";
    if (r === "faculty") return "facultyDashboard";
    return "studentDashboard";
  }, [loggedInUser?.role]);

  // ── Shared Framer Motion transition — single object, never recreated ──
  const motionTransition = useMemo(() => ({ duration: 0.15, ease: [0.16, 1, 0.3, 1] }), []);
  const motionInitial    = useMemo(() => ({ opacity: 0, y: 10 }), []);
  const motionAnimate    = useMemo(() => ({ opacity: 1, y: 0 }), []);
  const motionExit       = useMemo(() => ({ opacity: 0, y: -8 }), []);

  // ── Auth gate ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="enterprise-loading-screen">
        <div className="enterprise-loading-logo" aria-hidden="true">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
          </svg>
        </div>
        <div className="enterprise-loading-title">Edu<span style={{color:"var(--color-accent-violet,#8B5CF6)" }}>Nexus</span></div>
        <div className="enterprise-loading-subtitle">Initializing enterprise platform…</div>
        <div className="enterprise-loading-dots" aria-label="Loading">
          <div className="enterprise-loading-dot" />
          <div className="enterprise-loading-dot" />
          <div className="enterprise-loading-dot" />
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <LoginPage
        onLoginSuccess={(user) => {
          if (user.role === "super_admin" || user.role === "admin" || user.role === "university_admin" || user.role === "institute_admin") {
            setCurrentView("adminDashboard");
          } else if (user.role === "faculty") {
            setCurrentView("facultyDashboard");
          } else if (user.role === "student") {
            setCurrentView("studentDashboard");
          } else {
            setCurrentView("excelManager");
          }
        }}
      />
    );
  }

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <div className="app-layout">
      <AIChatFAB />

      {/* ── Sidebar ──────────────────────────────────────────────── */}
      <Sidebar
        role={loggedInUser?.role}
        currentView={currentView}
        setCurrentView={safeSetCurrentView}
        onLogout={logout}
      />

      {/* ── Main Area ────────────────────────────────────────────── */}
      <div className="app-main">
        <TopNavbar
          user={loggedInUser}
          isDriveConnected={isDriveConnected}
          driveUserName={driveUserName}
          currentView={currentView}
          onNavigate={safeSetCurrentView}
          onLogout={logout}
        />

        {/* ── File Name Prompt Modal ────────────────────────────── */}
        {showFileNamePrompt && (
          <Modal onClose={() => setShowFileNamePrompt(false)}>
            <h3>Enter Excel File Name</h3>
            <p>This name will be used for the exported Excel file.</p>
            <input
              className="modal-input"
              type="text"
              placeholder="e.g. Faculty_Activity_Report_2026"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && newFileName.trim()) confirmFileName();
              }}
            />
            <div className="modal-actions">
              <button className="btn small-btn cancel-btn" onClick={() => setShowFileNamePrompt(false)}>Cancel</button>
              <button className="btn primary-btn small-btn" onClick={confirmFileName} disabled={!newFileName.trim()}>Continue</button>
            </div>
          </Modal>
        )}

        <main className="main-content">
          <Suspense fallback={
            <div className="suspense-skeleton-grid" aria-label="Loading page...">
              <div className="suspense-skeleton-card" />
              <div className="suspense-skeleton-card" />
              <div className="suspense-skeleton-card" />
              <div className="suspense-skeleton-card" />
            </div>
          }>
            <AnimatePresence mode="wait">
              {/* ── Role-Based Dashboards ── */}
              {currentView === "adminDashboard" && (
                <motion.div key="adminDashboard" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <AdminDashboard setCurrentView={safeSetCurrentView} />
                </motion.div>
              )}
              {currentView === "facultyDashboard" && (
                <motion.div key="facultyDashboard" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <FacultyDashboard setCurrentView={safeSetCurrentView} />
                </motion.div>
              )}
              {currentView === "studentDashboard" && (
                <motion.div key="studentDashboard" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <StudentDashboard setCurrentView={safeSetCurrentView} />
                </motion.div>
              )}

              {/* ── Student Records ── */}
              {currentView === "studentRecords" && (
                <motion.div key="studentRecords" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition} className="dashboard-view animate-fade-in">
                  <div className="form-header-bar">
                    <button type="button" className="btn icon-btn" onClick={() => safeSetCurrentView("studentDashboard")}>← Back</button>
                    <h2>📚 Student Records</h2>
                    <div style={{ width: 44 }} />
                  </div>
                  <StudentRecords />
                </motion.div>
              )}

              {/* ── Faculty Data ── */}
              {currentView === "facultyData" && (
                <motion.div key="facultyData" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition} className="dashboard-view animate-fade-in">
                  <div className="form-header-bar">
                    <button type="button" className="btn icon-btn" onClick={() => safeSetCurrentView("facultyDashboard")}>← Back</button>
                    <h2>📋 Faculty Records</h2>
                    <div style={{ width: 44 }} />
                  </div>
                  <FacultyData renderExcelManager={() => (
                    <ExcelManager activeFileName={activeFileName} setActiveFileName={setActiveFileName} onOpenAddData={openAddDataFlow} onRefresh={() => {}} showToast={showToast} />
                  )} />
                </motion.div>
              )}

              {/* ── Excel Manager ── */}
              {currentView === "excelManager" && (
                <motion.div key="excelManager" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition} className="dashboard-view animate-fade-in">
                  <div className="form-header-bar" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
                    <div style={{ justifySelf: "start" }}>
                      <button type="button" className="btn small-btn" style={{ background: "var(--bg-secondary)", border: "1px solid var(--surface-border)", color: "var(--text-secondary)" }} onClick={() => safeSetCurrentView(getDashboardView())}>← Dashboard</button>
                    </div>
                    <h2 style={{ justifySelf: "center", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>🗄️ Data Manager</h2>
                    <div />
                  </div>
                  <ExcelManager activeFileName={activeFileName} setActiveFileName={setActiveFileName} onOpenAddData={openAddDataFlow} onRefresh={() => {}} showToast={showToast} />
                </motion.div>
              )}

              {/* ── Add Data ── */}
              {currentView === "addData" && (
                <motion.div key="addData" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <AddDataForm activeFileName={activeFileName} onBack={() => safeSetCurrentView("excelManager")} onRefresh={() => {}} showToast={showToast} />
                </motion.div>
              )}

              {/* ── Module Manager (Add New Form) ── */}
              {currentView === "moduleManager" && (
                <motion.div key="moduleManager" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <ModuleManager showToast={showToast} onRefresh={() => {}} onNavigate={setCurrentView} />
                </motion.div>
              )}


              {/* ── User Management (Super Admin only) ── */}
              {currentView === "userManagement" && (
                <motion.div key="userManagement" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition} className="dashboard-view animate-fade-in">
                  <div className="form-header-bar">
                    <button type="button" className="btn icon-btn" onClick={() => safeSetCurrentView("adminDashboard")}>← Dashboard</button>
                    <h2>👥 User Management</h2>
                    <div style={{ width: 44 }} />
                  </div>
                  <UserManagement currentUser={loggedInUser} />
                </motion.div>
              )}

              {/* ── User Profile ── */}
              {currentView === "userProfile" && (
                <motion.div key="userProfile" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <UserProfile showToast={showToast} onLogout={logout} onBack={() => safeSetCurrentView(getDashboardView())} />
                </motion.div>
              )}

              {/* ── My Assigned Modules ── */}
              {currentView === "assignedModules" && (
                <motion.div key="assignedModules" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <AssignedModulesView
                    showToast={showToast}
                    onBack={() => { setSelectedAssignmentId(null); setSelectedBatchId(null); safeSetCurrentView(getDashboardView()); }}
                    initialAssignmentId={selectedAssignmentId}
                    initialBatchId={selectedBatchId}
                  />
                </motion.div>
              )}

              {/* ── Queue Dashboard ── */}
              {currentView === "queueDashboard" && (
                <motion.div key="queueDashboard" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <div className="dashboard-view animate-fade-in" style={{ padding: "0" }}>
                    <div className="form-header-bar" style={{ padding: "20px 32px" }}>
                      <button type="button" className="btn icon-btn" onClick={() => safeSetCurrentView("adminDashboard")}>← Dashboard</button>
                    </div>
                    <QueueDashboard showToast={showToast} />
                  </div>
                </motion.div>
              )}

              {/* ── Enterprise AI Copilot ── */}
              {currentView === "aiCopilot" && (
                <motion.div key="aiCopilot" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <EnterpriseAIView user={loggedInUser} showToast={showToast} />
                </motion.div>
              )}

              {/* ── Institutional Intelligence ── */}
              {currentView === "institutionalIntelligence" && (
                <motion.div key="institutionalIntelligence" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <InstitutionalIntelligence
                    user={loggedInUser}
                    onBack={() => safeSetCurrentView(getDashboardView())}
                    showToast={showToast}
                  />
                </motion.div>
              )}

              {/* ── Enterprise Document Lifecycle Management ── */}

              {currentView === "documentVault" && (
                <motion.div key="documentVault" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <DocumentVault
                    user={loggedInUser}
                    showToast={showToast}
                  />
                </motion.div>
              )}

              {currentView === "exportCenter" && (
                <motion.div key="exportCenter" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <ExportCenter
                    user={loggedInUser}
                    showToast={showToast}
                  />
                </motion.div>
              )}

              {currentView === "archivalConsole" && (
                <motion.div key="archivalConsole" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <ArchivalConsole
                    user={loggedInUser}
                    showToast={showToast}
                  />
                </motion.div>
              )}

              {currentView === "auditTrail" && (
                <motion.div key="auditTrail" initial={motionInitial} animate={motionAnimate} exit={motionExit} transition={motionTransition}>
                  <AuditTrailViewer
                    user={loggedInUser}
                    showToast={showToast}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </Suspense>
        </main>
      </div>

      {/* ── Toast ────────────────────────────────────────────────── */}
      <Toast message={toast.message} type={toast.type} />

      {/* ── Global AI Chat ───────────────────────────────────────── */}
      {isLoggedIn && <GlobalAIChat />}

    </div>
  );
}

export default App;
