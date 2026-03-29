import React from "react";
import { useNavigate } from "react-router-dom";

function AccessDenied() {
  const navigate = useNavigate();
  let user = null;
  try { user = JSON.parse(localStorage.getItem("authUser") || "null"); } catch { user = null; }

  const goHome = () => {
    if (!user) { navigate("/login"); return; }
    if (user.role === "super_admin" || user.role === "admin") navigate("/admin");
    else if (user.role === "faculty") navigate("/faculty");
    else if (user.role === "student") navigate("/student");
    else navigate("/login");
  };

  return (
    <div className="access-denied-container animate-fade-in">
      <div className="status-card error-themed">
        <div className="status-icon-glow">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        </div>
        <h1 className="status-title">Security Restriction</h1>
        <p className="status-text">Your current clearance level does not permit access to this module. Please contact administration if you believe this is an error.</p>
        <div className="status-actions">
          <button className="btn primary-btn outline" onClick={goHome}>
            Return to Safety
          </button>
        </div>
      </div>
    </div>
  );
}

export default AccessDenied;
