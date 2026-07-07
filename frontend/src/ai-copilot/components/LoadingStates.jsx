import React, { memo } from "react";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

const baseStateStyle = {
  border: `1px solid ${tokens.colors.border}`,
  borderRadius: tokens.radius.md,
  color: tokens.colors.textMuted,
  padding: tokens.spacing.lg,
};

export const Skeleton = memo(function Skeleton({ lines = 3 }) {
  return (
    <div aria-hidden="true" style={{ display: "grid", gap: tokens.spacing.sm }}>
      {Array.from({ length: lines }).map((_, index) => (
        <div
          key={index}
          style={{
            height: index === lines - 1 ? 10 : 12,
            width: index === lines - 1 ? "68%" : "100%",
            borderRadius: tokens.radius.pill,
            background: tokens.colors.surfaceMuted,
          }}
        />
      ))}
    </div>
  );
});

export const TypingIndicator = memo(function TypingIndicator({ label = "Typing" }) {
  return (
    <div style={{ ...baseStateStyle, display: "inline-flex", gap: tokens.spacing.xs }}>
      <span>{label}</span>
      <span aria-hidden="true">...</span>
    </div>
  );
});

export const ThinkingAnimation = memo(function ThinkingAnimation({ label = "Thinking" }) {
  return (
    <div role="status" aria-live="polite" style={baseStateStyle}>
      {label}
    </div>
  );
});

export const EmptyState = memo(function EmptyState({ title = "Copilot ready", description = "No messages yet." }) {
  return (
    <div style={baseStateStyle}>
      <strong style={{ color: tokens.colors.text }}>{title}</strong>
      <p style={{ margin: `${tokens.spacing.xs} 0 0` }}>{description}</p>
    </div>
  );
});

export const ErrorState = memo(function ErrorState({ title = "Something went wrong", description = "The Copilot area is isolated from the portal." }) {
  return (
    <div role="alert" style={{ ...baseStateStyle, borderColor: tokens.colors.error }}>
      <strong style={{ color: tokens.colors.error }}>{title}</strong>
      <p style={{ margin: `${tokens.spacing.xs} 0 0` }}>{description}</p>
    </div>
  );
});
