import React, { memo } from "react";
import { AICopilotHeader } from "./AICopilotHeader";
import { AICopilotFooter } from "./AICopilotFooter";
import { EmptyState } from "./LoadingStates";

/**
 * CopilotPanel — Premium floating panel.
 * Phase 13: Fully isolated background with proper layering via .copilot-panel CSS class.
 * Supports open/closing animation state classes.
 * All logic preserved — only rendering class names changed.
 */
export const CopilotPanel = memo(function CopilotPanel({ header, children, footer, isOpen, isClosing }) {
  const panelClass = [
    "copilot-panel",
    isClosing ? "copilot-panel--closing" : isOpen ? "copilot-panel--open" : "",
  ].filter(Boolean).join(" ");

  return (
    <section
      aria-label="AI NAAC Copilot"
      className={panelClass}
    >
      {/* Panel header with premium branding */}
      <div className="copilot-panel-header">
        <div className="copilot-panel-logo" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/>
          </svg>
        </div>
        <div>
          <div className="copilot-panel-title">EduNexus AI Copilot</div>
          <div className="copilot-panel-subtitle">Institutional Intelligence Assistant</div>
        </div>
      </div>

      {/* Delegate to existing header component if provided */}
      {header && header !== true && header}

      {/* Content */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "grid", gap: "12px" }}>
        {children || <EmptyState />}
      </div>

      {/* Footer */}
      {footer || <AICopilotFooter />}
    </section>
  );
});

export default CopilotPanel;
