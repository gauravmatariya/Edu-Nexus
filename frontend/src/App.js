/**
 * App.js — application root.
 *
 * Responsibilities:
 *  1. Auth gate — render LoginPage if the user is not logged in.
 *  2. Google Drive status check on mount.
 *  3. Top-level view routing (excelManager | addData | userManagement).
 *  4. Fetch and own the storedData state (passed down as props).
 *
 * All heavy UI lives in the component files under src/components/.
 */

import React, { useState, useEffect, useCallback } from "react";
import "./App.css";

// Layout
import AppHeader from "./components/layout/AppHeader";

// Auth
import LoginPage from "./components/auth/LoginPage";

// Dashboard
import ExcelManager from "./components/dashboard/ExcelManager";
import AddDataForm  from "./components/dashboard/AddDataForm";

// Admin
import UserManagement from "./components/admin/UserManagement";

// Common
import Toast from "./components/common/Toast";
import Modal from "./components/common/Modal";

// Hooks
import useAuth  from "./hooks/useAuth";
import useToast from "./hooks/useToast";

// API
import {
  fetchActivities,
  checkDriveStatus,
  getDriveUserProfile,
} from "./lib/api";

// ─────────────────────────────────────────────────────────────────────────────

function App() {
  const { isLoggedIn, loggedInUser, login, signup, logout, loading } = useAuth();
  const { toast, showToast } = useToast();

  // ── View routing ────────────────────────────────────────────────────────────
  // Possible values: "excelManager" | "addData" | "userManagement"
  const [currentView, setCurrentView] = useState("excelManager");

  // ── Stored activity data ─────────────────────────────────────────────────
  const [storedData, setStoredData] = useState({});

  // ── File name for the current working export file ────────────────────────
  const [activeFileName,      setActiveFileName]      = useState("");
  const [showFileNamePrompt,  setShowFileNamePrompt]  = useState(false);
  const [newFileName,         setNewFileName]         = useState("");

  // ── Google Drive ──────────────────────────────────────────────────────────
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [driveUserName,    setDriveUserName]    = useState(null);

  // ─────────────────────────────────────────────────────────────────────────
  // Data fetching
  // ─────────────────────────────────────────────────────────────────────────

  const loadActivities = useCallback(async () => {
    try {
      const data = await fetchActivities();
      setStoredData(data);
    } catch (err) {
      console.error("Failed to fetch activities", err);
    }
  }, []);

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
    }
  }, []);

  useEffect(() => {
    if (isLoggedIn) {
      checkDrive();
      loadActivities();
    }
  }, [isLoggedIn, checkDrive, loadActivities]);

  // ─────────────────────────────────────────────────────────────────────────
  // Auth gate
  // ─────────────────────────────────────────────────────────────────────────

  // Show a full-screen spinner while Supabase resolves the session.
  // Without this, there's a brief flash of the LoginPage on every page refresh.
  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", flexDirection: "column", gap: "1rem", background: "var(--bg-primary, #0f172a)" }}>
        <span className="login-spinner" style={{ width: 40, height: 40, borderWidth: 4 }} />
        <p style={{ color: "var(--text-muted, #94a3b8)", fontFamily: "Inter, sans-serif" }}>Loading…</p>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <LoginPage
        onLoginSuccess={(user) => {
          // onAuthStateChange in useAuth sets loggedInUser automatically.
          // We just handle post-login routing here.
          setCurrentView("excelManager");
        }}
      />
    );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Handlers
  // ─────────────────────────────────────────────────────────────────────────

  const openAddDataFlow = () => {
    setNewFileName("");
    setShowFileNamePrompt(true);
  };

  const confirmFileName = () => {
    if (!newFileName.trim()) return;
    setActiveFileName(newFileName.trim());
    setShowFileNamePrompt(false);
    setCurrentView("addData");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleConnectDrive = () => {
    const apiBase =
      process.env.REACT_APP_API_URL || "http://localhost:5000";
    window.location.href = `${apiBase}/auth/google`;
  };

  const handleManageUsers = () => {
    setCurrentView((prev) =>
      prev === "userManagement" ? "excelManager" : "userManagement"
    );
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="layout">

      {/* ── File Name Prompt Modal ─────────────────────────────────────── */}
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
            <button
              className="btn small-btn cancel-btn"
              onClick={() => setShowFileNamePrompt(false)}
            >
              Cancel
            </button>
            <button
              className="btn primary-btn small-btn"
              onClick={confirmFileName}
              disabled={!newFileName.trim()}
            >
              Continue
            </button>
          </div>
        </Modal>
      )}

      {/* ── App Header ──────────────────────────────────────────────────── */}
      <AppHeader
        loggedInUser={loggedInUser}
        isDriveConnected={isDriveConnected}
        driveUserName={driveUserName}
        currentView={currentView}
        onLogout={logout}
        onManageUsers={handleManageUsers}
        onConnectDrive={handleConnectDrive}
      />

      {/* ── Main Content ────────────────────────────────────────────────── */}
      <main className="main-content">

        {/* Excel Manager (default view) */}
        {currentView === "excelManager" && (
          <ExcelManager
            storedData={storedData}
            activeFileName={activeFileName}
            setActiveFileName={setActiveFileName}
            onOpenAddData={openAddDataFlow}
            onRefresh={loadActivities}
            showToast={showToast}
          />
        )}

        {/* Add Data — bulk form */}
        {currentView === "addData" && (
          <AddDataForm
            activeFileName={activeFileName}
            onBack={() => setCurrentView("excelManager")}
            onRefresh={loadActivities}
            showToast={showToast}
          />
        )}

        {/* User Management (Admin/Super Admin only) */}
        {currentView === "userManagement" && (
          <div className="dashboard-view animate-fade-in">
            <div className="form-header-bar">
              <button
                type="button"
                className="btn icon-btn"
                onClick={() => setCurrentView("excelManager")}
              >
                ← Back to Dashboard
              </button>
              <h2>👥 User Management</h2>
              <div style={{ width: 44 }} />
            </div>
            <UserManagement currentUser={loggedInUser} />
          </div>
        )}

      </main>

      {/* ── Global Toast ────────────────────────────────────────────────── */}
      <Toast message={toast.message} type={toast.type} />

    </div>
  );
}

export default App;
