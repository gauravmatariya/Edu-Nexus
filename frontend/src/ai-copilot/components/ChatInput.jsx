import React, { memo, useState } from "react";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const ChatInput = memo(function ChatInput({ onSend, disabled = false, placeholder = "Ask Copilot..." }) {
  const [input, setInput] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || disabled) return;
    onSend?.(input);
    setInput("");
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", gap: tokens.spacing.sm }}>
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        style={{
          flex: 1,
          padding: tokens.spacing.md,
          borderRadius: tokens.radius.md,
          border: `1px solid ${tokens.colors.border}`,
          background: tokens.colors.surface,
          color: tokens.colors.text
        }}
      />
      <button
        type="submit"
        disabled={disabled || !input.trim()}
        style={{
          padding: `0 ${tokens.spacing.lg}`,
          borderRadius: tokens.radius.md,
          background: disabled || !input.trim() ? tokens.colors.surfaceMuted : tokens.colors.accent,
          color: disabled || !input.trim() ? tokens.colors.textMuted : "#fff",
          border: "none",
          cursor: disabled || !input.trim() ? "not-allowed" : "pointer",
        }}
      >
        Send
      </button>
    </form>
  );
});

export default ChatInput;
