import React, { memo } from "react";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const AICopilotFooter = memo(function AICopilotFooter({ children }) {
  return (
    <footer style={{ borderTop: `1px solid ${tokens.colors.border}`, padding: tokens.spacing.lg }}>
      {children || <span style={{ color: tokens.colors.textMuted }}>Copilot foundation disabled</span>}
    </footer>
  );
});

export default AICopilotFooter;
