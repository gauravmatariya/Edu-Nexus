import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import "./IntelligenceChat.css";

/**
 * IntelligenceChat — Premium AI Copilot floating chat panel.
 * Phase 13 Enterprise edition: glassmorphic panel, animated bubbles,
 * gradient send button, typing indicator, suggestion chips.
 */
export default function IntelligenceChat({ isOpen, onClose, contextData }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput]       = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg = { role: "user", content: input.trim(), timestamp: new Date() };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    try {
      const token = localStorage.getItem("auth_token") || localStorage.getItem("token") || "";
      const res = await fetch("http://localhost:5000/api/chat/message", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          message: userMsg.content,
          sessionId: null,
          workspaceContext: contextData?.workspace_state
        })
      });

      const data = await res.json();

      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      } else if (data.response || data.content) {
        setMessages((prev) => [...prev, {
          role: "assistant",
          content: data.response || data.content
        }]);
      }
    } catch (err) {
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: "I'm having trouble connecting right now. Please check the server and try again.",
        isError: true
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSuggestion = (text) => {
    setInput(text);
  };

  const contextLabel = contextData?.workspace_state?.module_id
    ? `Module: ${contextData.workspace_state.module_id}`
    : "General Context";

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="intelligence-chat-panel"
          initial={{ opacity: 0, scale: 0.92, y: 24, x: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 20, x: 16 }}
          transition={{ type: "spring", stiffness: 340, damping: 28 }}
        >
          {/* ── Header ── */}
          <div className="chat-header">
            <div className="header-title">
              <div className="header-logo" aria-hidden="true">✨</div>
              <div className="header-text">
                <h3>EduNexus Copilot</h3>
                <div className="header-status">
                  <span className="header-status-dot" />
                  AI Ready
                </div>
              </div>
            </div>
            <button className="ic-close-btn" onClick={onClose} aria-label="Close Copilot">
              ✕
            </button>
          </div>

          {/* ── Context bar ── */}
          <div className="chat-context-bar">
            <span className="context-chip">{contextLabel}</span>
          </div>

          {/* ── Messages ── */}
          <div className="chat-messages">
            {messages.length === 0 && (
              <div className="chat-empty">
                <div className="chat-empty-icon" aria-hidden="true">🧠</div>
                <p>How can I help you today?</p>
                <p className="chat-empty-sub">
                  Ask me anything about your institution, documents, or accreditation status.
                </p>
                <div className="suggestion-chips">
                  <button onClick={() => handleSuggestion("What are my pending tasks?")}>
                    What are my pending tasks?
                  </button>
                  <button onClick={() => handleSuggestion("Check accreditation readiness")}>
                    Check accreditation readiness
                  </button>
                  <button onClick={() => handleSuggestion("Summarize recent document uploads")}>
                    Summarize recent document uploads
                  </button>
                </div>
              </div>
            )}

            {messages.map((msg, idx) => (
              <div key={idx} className={`chat-message ${msg.role} ${msg.isError ? "error" : ""}`}>
                <div className="message-content">
                  {msg.content}
                </div>
                {msg.sources && msg.sources.length > 0 && (
                  <div className="message-sources">
                    {msg.sources.map((s, i) => (
                      <span key={i} className="source-tag">{s.title || "Record"}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="chat-message assistant">
                <div className="typing-indicator" aria-label="AI is thinking">
                  <span /><span /><span />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* ── Input area ── */}
          <div className="chat-input-area">
            <textarea
              placeholder="Ask Copilot…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              aria-label="Message input"
              disabled={isLoading}
            />
            <button
              className="ic-send-btn"
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
              aria-label="Send message"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor"
                strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
