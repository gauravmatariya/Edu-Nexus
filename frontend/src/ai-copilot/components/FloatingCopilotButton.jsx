import React, { memo } from "react";
import { AI_COPILOT_DISPLAY_NAME } from "../config/constants";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const FloatingCopilotButton = memo(function FloatingCopilotButton({ label = AI_COPILOT_DISPLAY_NAME, onClick, disabled = true }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        border: "none",
        borderRadius: tokens.radius.pill,
        boxShadow: tokens.shadows.md,
        cursor: disabled ? "not-allowed" : "pointer",
        padding: `${tokens.spacing.sm} ${tokens.spacing.lg}`,
      }}
    >
      {label}
    </button>
  );
});

export default FloatingCopilotButton;
