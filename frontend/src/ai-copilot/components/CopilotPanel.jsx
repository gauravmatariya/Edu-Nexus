import React, { memo } from "react";
import { AICopilotHeader } from "./AICopilotHeader";
import { AICopilotFooter } from "./AICopilotFooter";
import { EmptyState } from "./LoadingStates";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const CopilotPanel = memo(function CopilotPanel({ header, children, footer }) {
  return (
    <section
      aria-label="AI NAAC Copilot"
      style={{
        background: tokens.glass.background,
        backdropFilter: tokens.glass.backdropFilter,
        border: tokens.glass.border,
        borderRadius: tokens.radius.lg,
        boxShadow: tokens.shadows.lg,
        overflow: "hidden",
      }}
    >
      {header || <AICopilotHeader />}
      <div style={{ display: "grid", gap: tokens.spacing.md, padding: tokens.spacing.lg }}>
        {children || <EmptyState />}
      </div>
      {footer || <AICopilotFooter />}
    </section>
  );
});

export default CopilotPanel;
