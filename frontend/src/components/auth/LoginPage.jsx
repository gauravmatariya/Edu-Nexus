import React, { useState } from "react";
import LoginForm from "./LoginForm";
import SignupForm from "./SignupForm";

/**
 * LoginPage — full-screen auth container with Login / Sign Up tabs.
 *
 * Props:
 *  onLoginSuccess - (user) => void  called after successful login or signup
 */
function LoginPage({ onLoginSuccess }) {
  const [activeTab, setActiveTab] = useState("login"); // "login" | "signup"
  const [prevTab,   setPrevTab]   = useState(null);

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    setPrevTab(activeTab);
    setActiveTab(tab);
  };

  // Slide direction based on which tab we're moving to.
  const slideClass =
    prevTab === null
      ? ""
      : activeTab === "signup"
      ? "tab-slide-in"
      : "tab-slide-in-rev";

  return (
    <div className="login-page">
      <div className={`login-card ${activeTab === "signup" ? "signup-mode" : ""}`}>
        {/* Brand */}
        <div className="login-logo">
          <span className="login-logo-icon">📊</span>
          <h1>Academic Data Portal</h1>
          <p>University Data Management System</p>
        </div>

        {/* Tabs */}
        <div className="auth-tabs">
          <button
            className={`auth-tab ${activeTab === "login" ? "active" : ""}`}
            onClick={() => switchTab("login")}
          >
            🔐 Login
          </button>
          <button
            className={`auth-tab ${activeTab === "signup" ? "active" : ""}`}
            onClick={() => switchTab("signup")}
          >
            ✨ Sign Up
          </button>
        </div>

        {/* Panel — key forces remount on tab switch to reset form state */}
        <div key={activeTab} className={slideClass}>
          {activeTab === "login" ? (
            <LoginForm
              onSuccess={onLoginSuccess}
              onSwitchToSignup={() => switchTab("signup")}
            />
          ) : (
            <SignupForm
              onSuccess={onLoginSuccess}
              onSwitchToLogin={() => switchTab("login")}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
