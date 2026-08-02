import React, { memo } from "react";
import { AI_COPILOT_DISPLAY_NAME } from "../config/constants";

/**
 * FloatingCopilotButton — Premium floating action button.
 * Phase 13: Repositioned to bottom-right via .copilot-fab CSS class.
 * All positioning handled by CSS (no inline style position).
 * Preserves all existing props (label, onClick, disabled).
 */
export const FloatingCopilotButton = memo(function FloatingCopilotButton({
  label = AI_COPILOT_DISPLAY_NAME,
  onClick,
  disabled = true,
  hasNotification = false,
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="copilot-fab"
      title={label}
    >
      {/* Notification pulse dot */}
      {hasNotification && (
        <span className="copilot-notif-dot" aria-hidden="true" />
      )}

      {/* Orbit dots */}
      <span className="copilot-fab-orbit" aria-hidden="true">
        <span className="copilot-fab-dot copilot-fab-dot--1" />
        <span className="copilot-fab-dot copilot-fab-dot--2" />
        <span className="copilot-fab-dot copilot-fab-dot--3" />
      </span>

      {/* Icon */}
      <span className="copilot-fab-icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/>
        </svg>
      </span>
    </button>
  );
});

export default FloatingCopilotButton;
