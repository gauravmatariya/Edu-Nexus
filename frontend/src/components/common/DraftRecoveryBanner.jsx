/**
 * components/common/DraftRecoveryBanner.jsx
 *
 * Displays a dismissible banner at the top of a module form
 * when an unfinished autosaved draft exists for this module.
 *
 * Props:
 *   savedAt    — ISO date string of when the draft was saved
 *   onResume   — () => void — load draft data
 *   onDiscard  — () => void — delete draft and start fresh
 */

import React, { useState } from "react";

export default function DraftRecoveryBanner({ savedAt, onResume, onDiscard }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  const when = savedAt
    ? (() => {
        try {
          const d = new Date(savedAt);
          const diff = (Date.now() - d) / 1000;
          if (diff < 60)    return "just now";
          if (diff < 3600)  return `${Math.floor(diff / 60)} min ago`;
          if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
          return d.toLocaleDateString();
        } catch { return "recently"; }
      })()
    : "recently";

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: "12px",
      padding: "12px 18px",
      background: "linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(251, 191, 36, 0.08))",
      border: "1px solid rgba(245, 158, 11, 0.35)",
      borderRadius: "10px",
      marginBottom: "16px",
      flexWrap: "wrap",
    }}>
      {/* Icon */}
      <span style={{ fontSize: "20px", flexShrink: 0 }}>📝</span>

      {/* Message */}
      <div style={{ flex: 1, minWidth: "200px" }}>
        <span style={{
          fontSize: "13px",
          fontWeight: 600,
          color: "var(--text-primary, #e2e8f0)",
          letterSpacing: "0.01em",
        }}>
          Unsaved draft found
        </span>
        <span style={{
          fontSize: "12px",
          color: "var(--text-secondary, #94a3b8)",
          marginLeft: "8px",
        }}>
          Last saved {when}
        </span>
      </div>

      {/* Actions */}
      <div style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
        <button
          onClick={() => { onResume?.(); setDismissed(true); }}
          style={{
            padding: "6px 14px",
            borderRadius: "7px",
            border: "1px solid rgba(245, 158, 11, 0.5)",
            background: "rgba(245, 158, 11, 0.15)",
            color: "#fbbf24",
            fontSize: "12px",
            fontWeight: 600,
            cursor: "pointer",
            transition: "all 0.2s",
          }}
          onMouseEnter={e => { e.currentTarget.style.background = "rgba(245, 158, 11, 0.25)"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "rgba(245, 158, 11, 0.15)"; }}
        >
          Resume Draft
        </button>

        <button
          onClick={() => { onDiscard?.(); setDismissed(true); }}
          style={{
            padding: "6px 14px",
            borderRadius: "7px",
            border: "1px solid rgba(148, 163, 184, 0.25)",
            background: "transparent",
            color: "var(--text-secondary, #94a3b8)",
            fontSize: "12px",
            fontWeight: 500,
            cursor: "pointer",
            transition: "all 0.2s",
          }}
          onMouseEnter={e => { e.currentTarget.style.background = "rgba(148, 163, 184, 0.1)"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
        >
          Discard
        </button>

        <button
          onClick={() => setDismissed(true)}
          style={{
            padding: "4px 8px",
            borderRadius: "6px",
            border: "none",
            background: "transparent",
            color: "var(--text-secondary, #94a3b8)",
            fontSize: "16px",
            cursor: "pointer",
            lineHeight: 1,
          }}
          title="Dismiss"
        >
          ×
        </button>
      </div>
    </div>
  );
}
