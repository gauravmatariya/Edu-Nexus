import React from "react";

/**
 * PageHeader — Premium, futuristic page header component.
 *
 * Props:
 *   icon      — emoji or ReactNode for the header icon
 *   title     — main page title
 *   subtitle  — optional description below the title
 *   accentColor — CSS color string for accent theming (default: primary indigo)
 *   accentGradient — gradient string (default: indigo→purple)
 *   children  — optional right-side actions (buttons, badges)
 *   compact   — if true, uses a smaller, slimmer variant
 *   className — optional additional class name
 */
function PageHeader({
  icon,
  title,
  subtitle,
  accentColor = "rgba(99,102,241,0.7)",
  accentGradient = "linear-gradient(135deg, #6366f1, #8b5cf6, #06b6d4)",
  children,
  compact = false,
  className = "",
}) {
  return (
    <div className={`ph-premium ${compact ? "ph-compact" : ""} ${className}`}>
      {/* Animated background layers */}
      <div className="ph-bg-layer">
        <div className="ph-orb ph-orb-1" style={{ background: accentColor }} />
        <div className="ph-orb ph-orb-2" style={{ background: accentColor }} />
        <div className="ph-grid-lines" />
        <div className="ph-accent-line" style={{ background: accentGradient }} />
      </div>

      {/* Content */}
      <div className="ph-content">
        <div className="ph-left">
          {icon && (
            <div className="ph-icon-wrap">
              <div className="ph-icon-bg" style={{ background: accentGradient }} />
              <span className="ph-icon">{icon}</span>
              <div className="ph-icon-ring" style={{ borderColor: accentColor }} />
            </div>
          )}
          <div className="ph-text">
            <h2 className="ph-title">{title}</h2>
            {subtitle && <p className="ph-subtitle">{subtitle}</p>}
          </div>
        </div>
        {children && <div className="ph-actions">{children}</div>}
      </div>

      {/* Bottom shimmer line */}
      <div className="ph-shimmer" style={{ background: accentGradient }} />
    </div>
  );
}

export default PageHeader;
