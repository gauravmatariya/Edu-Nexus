import React, { memo } from "react";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const ChatBubble = memo(function ChatBubble({ role = "assistant", children }) {
  const isUser = role === "user";

  return (
    <div
      style={{
        alignSelf: isUser ? "flex-end" : "flex-start",
        background: isUser ? tokens.colors.accent : tokens.colors.surfaceMuted,
        borderRadius: tokens.radius.lg,
        color: isUser ? "#ffffff" : tokens.colors.text,
        maxWidth: "78%",
        padding: `${tokens.spacing.sm} ${tokens.spacing.md}`,
      }}
    >
      {children}
    </div>
  );
});

export default ChatBubble;
