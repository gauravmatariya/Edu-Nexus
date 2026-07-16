/**
 * BundleCard.jsx
 *
 * A reusable, premium-styled collapsible card for grouping modules into
 * named bundles (e.g. "2026 Data", "2027 Data", "NAAC Cycle 2", etc.).
 *
 * Design language matches the premium cards used on the "My Modules"
 * (AssignedModulesView) page — same dark theme, gradients, shadows,
 * border-radius, hover effects, and micro-animations.
 *
 * Props:
 *   icon        — emoji / React node shown as the bundle icon (default "🗂️")
 *   title       — bundle heading, e.g. "2026 Data"
 *   subtitle    — secondary label, e.g. "Default Modules"
 *   moduleCount — total number of modules in this bundle
 *   filledCount — (optional) number of filled / completed modules
 *   expanded    — boolean controlling expanded state
 *   onToggle    — callback invoked when the card is clicked
 *   accentGrad  — CSS gradient for the accent bar (default indigo→violet)
 *   accentColor — main accent colour used for badges (default #6366f1)
 *   children    — content rendered inside the collapsible body
 */

import React from "react";

function ChevronIcon({ expanded }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`bundle-card-chevron ${expanded ? "bundle-card-chevron-open" : ""}`}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="bundle-card-chevron"
      style={{ transform: "rotate(-90deg)" }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export default function BundleCard({
  icon = "🗂️",
  title = "Bundle",
  subtitle = "Modules",
  moduleCount = 0,
  filledCount = 0,
  expanded = true,
  onToggle,
  onClick,
  accentGrad = "linear-gradient(135deg, #6366f1, #8b5cf6)",
  accentColor = "#6366f1",
  children,
}) {
  const isNavMode = !children;

  return (
    <div className={`bundle-card ${expanded && !isNavMode ? "bundle-card-expanded" : ""} ${isNavMode ? "bundle-card-nav" : ""}`}>
      {/* Top accent bar — gradient strip identical to am-module-card::before */}
      <div className="bundle-card-accent" style={{ background: accentGrad }} />

      {/* ── Clickable header ── */}
      <button
        type="button"
        className="bundle-card-header"
        onClick={isNavMode ? onClick : onToggle}
        aria-expanded={isNavMode ? undefined : expanded}
      >
        {/* Icon box — mirrors .am-module-icon */}
        <div className="bundle-card-icon">
          <span className="bundle-card-icon-emoji">{icon}</span>
        </div>

        {/* Title + Subtitle */}
        <div className="bundle-card-info">
          <div className="bundle-card-title">{title}</div>
          <div className="bundle-card-subtitle">{subtitle}</div>
        </div>

        {/* Module count badge */}
        <span
          className="bundle-card-badge"
          style={{
            background: `${accentColor}15`,
            borderColor: `${accentColor}30`,
            color: accentColor,
          }}
        >
          {moduleCount} {moduleCount === 1 ? "Module" : "Modules"}
        </span>

        {/* Filled count badge — shown only when > 0 */}
        {filledCount > 0 && (
          <span className="bundle-card-badge bundle-card-badge-filled">
            ✓ {filledCount} filled
          </span>
        )}

        {/* Indicator */}
        {isNavMode ? <ArrowRightIcon /> : <ChevronIcon expanded={expanded} />}
      </button>

      {/* ── Collapsible body ── */}
      {!isNavMode && (
        <div className={`bundle-card-body ${expanded ? "bundle-card-body-open" : ""}`}>
          <div className="bundle-card-content">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
