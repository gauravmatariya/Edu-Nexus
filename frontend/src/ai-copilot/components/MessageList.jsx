import React, { memo } from "react";
import { ChatBubble } from "./ChatBubble";
import { EmptyState } from "./LoadingStates";
import { AI_COPILOT_THEME_TOKENS as tokens } from "../config/themeTokens";

export const MessageList = memo(function MessageList({ messages = [] }) {
  if (!messages.length) {
    return <EmptyState />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: tokens.spacing.md, padding: tokens.spacing.md }}>
      {messages.map((msg, idx) => (
        <ChatBubble key={msg.id || idx} role={msg.role}>
          {msg.content}
        </ChatBubble>
      ))}
    </div>
  );
});

export default MessageList;
