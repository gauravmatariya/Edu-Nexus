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
      {/* ── Premium animated mesh background ── */}
      <div className="auth-mesh-bg" aria-hidden="true">
        <div className="auth-mesh-blob auth-mesh-blob--1" />
        <div className="auth-mesh-blob auth-mesh-blob--2" />
        <div className="auth-mesh-blob auth-mesh-blob--3" />
      </div>

      {/* ── Floating particles ── */}
      <div className="auth-particles" aria-hidden="true">
        <div className="auth-particle" />
        <div className="auth-particle" />
        <div className="auth-particle" />
        <div className="auth-particle" />
        <div className="auth-particle" />
        <div className="auth-particle" />
      </div>

      {/* ── Ambient glow behind card ── */}
      <div className="auth-ambient-glow" aria-hidden="true" />

      {/* ── Nebula floating orbs — existing decorative ── */}
      <div className="nebula-orb nebula-orb--1" aria-hidden="true" />
      <div className="nebula-orb nebula-orb--2" aria-hidden="true" />
      <div className="nebula-orb nebula-orb--3" aria-hidden="true" />

      <div className={`login-card ${activeTab === "signup" ? "signup-mode" : ""}`}>
        {/* ── Animated border glow ── */}
        <div className="auth-card-border-glow" aria-hidden="true" />

        {/* Brand */}
        <div className="login-logo">
          <span className="login-logo-icon">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
            </svg>
          </span>
          <h1>Edu<span style={{color: "var(--primary-light, #60a5fa)"}}>Nexus</span></h1>
          <p>Smart Academic Management Platform</p>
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
