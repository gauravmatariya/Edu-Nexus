import React, { memo } from "react";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const MessageCard = memo(function MessageCard({ title, description, footer }) {
  return (
    <article style={{ border: `1px solid ${tokens.colors.border}`, borderRadius: tokens.radius.md, padding: tokens.spacing.lg }}>
      {title && <strong style={{ color: tokens.colors.text }}>{title}</strong>}
      {description && <p style={{ color: tokens.colors.textMuted, margin: `${tokens.spacing.xs} 0 0` }}>{description}</p>}
      {footer && <div style={{ marginTop: tokens.spacing.md }}>{footer}</div>}
    </article>
  );
});

export default MessageCard;
