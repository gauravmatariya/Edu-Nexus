import React, { memo } from "react";
import { AI_COPILOT_DISPLAY_NAME } from "../config/constants";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const AICopilotHeader = memo(function AICopilotHeader({ title = AI_COPILOT_DISPLAY_NAME, subtitle }) {
  return (
    <header style={{ borderBottom: `1px solid ${tokens.colors.border}`, padding: tokens.spacing.lg }}>
      <strong style={{ color: tokens.colors.text }}>{title}</strong>
      {subtitle && <p style={{ color: tokens.colors.textMuted, margin: `${tokens.spacing.xs} 0 0` }}>{subtitle}</p>}
    </header>
  );
});

export default AICopilotHeader;
