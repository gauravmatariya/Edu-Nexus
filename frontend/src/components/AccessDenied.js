import React from "react";

function AccessDenied({ setCurrentView }) {
  const role = localStorage.getItem("auth_role");

  const goHome = () => {
    if (!setCurrentView) return;
    if (role === "super_admin" || role === "admin") setCurrentView("adminDashboard");
    else if (role === "faculty") setCurrentView("facultyDashboard");
    else if (role === "student") setCurrentView("studentDashboard");
    else setCurrentView("excelManager");
  };

  return (
    <div className="access-denied-container animate-fade-in">
      <div className="status-card error-themed">
        <div className="status-icon-glow">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <h1 className="status-title">Security Restriction</h1>
        <p className="status-text">Your current clearance level does not permit access to this module.</p>
        <div className="status-actions">
          <button className="btn primary-btn small-btn" onClick={goHome}>Return to Dashboard</button>
        </div>
      </div>
    </div>
  );
}

export default AccessDenied;
