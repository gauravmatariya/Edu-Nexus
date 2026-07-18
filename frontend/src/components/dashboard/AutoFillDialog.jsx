/**
 * AutoFillDialog.jsx — Choice dialog shown when user opens a form.
 *
 * Presents two options:
 *  1. 🤖 AI Auto Fill (Recommended) — triggers the auto-fill workflow
 *  2. ✍️ Manual Fill — skips AI, shows empty form
 */

import React from "react";

function SparkleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z" />
    </svg>
  );
}

function PenIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </svg>
  );
}

export default function AutoFillDialog({ moduleName, moduleIcon, fieldCount, onAutoFill, onManual, onClose }) {
  return (
    <div className="autofill-dialog-overlay" onClick={onClose}>
      <div className="autofill-dialog" onClick={e => e.stopPropagation()}>
        <div className="autofill-dialog-header">
          <div className="autofill-dialog-icon-wrap">
            <span className="autofill-dialog-module-icon">{moduleIcon || "📋"}</span>
          </div>
          <h3 className="autofill-dialog-title">{moduleName || "Module Form"}</h3>
          <p className="autofill-dialog-subtitle">
            This form has <strong>{fieldCount}</strong> field{fieldCount !== 1 ? "s" : ""}. How would you like to fill it?
          </p>
        </div>

        <div className="autofill-dialog-options">
          <button
            className="autofill-option autofill-option-ai"
            onClick={onAutoFill}
          >
            <div className="autofill-option-icon-wrap ai-glow">
              <SparkleIcon />
            </div>
            <div className="autofill-option-info">
              <span className="autofill-option-title">AI Auto Fill</span>
              <span className="autofill-option-desc">
                Intelligently populate fields from your Knowledge Base and previous submissions
              </span>
            </div>
            <span className="autofill-option-badge">Recommended</span>
          </button>

          <button
            className="autofill-option autofill-option-manual"
            onClick={onManual}
          >
            <div className="autofill-option-icon-wrap manual-icon">
              <PenIcon />
            </div>
            <div className="autofill-option-info">
              <span className="autofill-option-title">Manual Fill</span>
              <span className="autofill-option-desc">
                Start with an empty form and fill everything yourself
              </span>
            </div>
          </button>
        </div>

        <button className="autofill-dialog-close" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
