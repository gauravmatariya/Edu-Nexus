import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import "./IntelligenceChat.css";
import backendApi from "../../services/api";

/**
 * IntelligenceChat — Premium AI Copilot floating chat panel.
 * Phase 14 Enterprise edition: full chat with graceful offline fallback,
 * session continuity, animated typing indicator, suggestion chips,
 * and rich glassmorphic design.
 */
export default function IntelligenceChat({ isOpen, onClose, contextData }) {
  const [messages, setMessages]     = useState([]);
  const [input, setInput]           = useState("");
  const [isLoading, setIsLoading]   = useState(false);
  const [sessionId, setSessionId]   = useState(null);
  const [aiStatus, setAiStatus]     = useState("checking"); // "ready" | "offline" | "checking"
  const messagesEndRef = useRef(null);
  const inputRef       = useRef(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  // Focus input when panel opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 300);
      checkAIStatus();
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkAIStatus = async () => {
    setAiStatus("checking");
    try {
      const res = await backendApi.get("/api/copilot/status", { timeout: 5000 });
      setAiStatus(res.data?.success !== false ? "ready" : "offline");
    } catch {
      setAiStatus("offline");
    }
  };

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg = {
      role:      "user",
      content:   input.trim(),
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMsg]);
    const userInput = input.trim();
    setInput("");
    setIsLoading(true);

    try {
      const res = await backendApi.post("/api/chat/message", {
        message:          userInput,
        sessionId:        sessionId || null,
        workspaceContext: contextData?.workspace_state || null,
      }, { timeout: 45000 });

      const data = res.data;

      // Persist session so conversation has context
      if (data.session_id) setSessionId(data.session_id);

      const responseContent =
        data?.message?.content ||
        data?.response ||
        data?.content ||
        "I processed your request but received an empty response. Please try again.";

      const sources = data?.message?.sources || data?.sources || [];

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: responseContent, sources, timestamp: new Date() },
      ]);
      setAiStatus("ready");
    } catch (err) {
      console.error("Copilot API Error:", err);

      let errorMsg =
        "I'm having trouble connecting right now. Please ensure the AI server is running and try again.";

      if (err.response?.status === 401) {
        errorMsg = "Your session has expired. Please refresh the page and log in again.";
      } else if (err.response?.status === 503) {
        errorMsg = "The AI engine is starting up. Please wait a moment and try again.";
      } else if (err.code === "ECONNABORTED") {
        errorMsg = "The AI took too long to respond. Please try a simpler question.";
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: errorMsg, isError: true, timestamp: new Date() },
      ]);
      setAiStatus("offline");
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
    inputRef.current?.focus();
  };

  const clearChat = () => {
    setMessages([]);
    setSessionId(null);
  };

  const contextLabel = contextData?.workspace_state?.module_id
    ? `Module: ${contextData.workspace_state.module_id}`
    : "General Context";

  const statusConfig = {
    ready:    { dot: "#22c55e", label: "AI Ready",    pulse: true  },
    offline:  { dot: "#ef4444", label: "Offline",     pulse: false },
    checking: { dot: "#eab308", label: "Connecting…", pulse: true  },
  }[aiStatus] || { dot: "#6b7280", label: "Unknown", pulse: false };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="intelligence-chat-panel"
          initial={{ opacity: 0, scale: 0.92, y: 24, x: 16 }}
          animate={{ opacity: 1, scale: 1,    y: 0,  x: 0  }}
          exit={{    opacity: 0, scale: 0.9,  y: 20, x: 16 }}
          transition={{ type: "spring", stiffness: 340, damping: 28 }}
          role="dialog"
          aria-label="EduNexus AI Copilot"
        >
          {/* ── Header ── */}
          <div className="chat-header">
            <div className="header-title">
              <motion.div
                className="header-logo"
                aria-hidden="true"
                animate={{ rotate: [0, 15, -10, 0] }}
                transition={{ duration: 3, repeat: Infinity, repeatDelay: 5 }}
              >
                ✨
              </motion.div>
              <div className="header-text">
                <h3>EduNexus Copilot</h3>
                <div className="header-status">
                  <motion.span
                    className="header-status-dot"
                    style={{ background: statusConfig.dot }}
                    animate={statusConfig.pulse ? { opacity: [1, 0.4, 1] } : {}}
                    transition={{ duration: 1.5, repeat: Infinity }}
                  />
                  {statusConfig.label}
                </div>
              </div>
            </div>
            <div className="chat-header-actions">
              {messages.length > 0 && (
                <button
                  className="ic-icon-btn"
                  onClick={clearChat}
                  title="Clear conversation"
                  aria-label="Clear conversation"
                >
                  🗑
                </button>
              )}
              <button
                className="ic-icon-btn"
                onClick={checkAIStatus}
                title="Refresh AI status"
                aria-label="Refresh connection"
              >
                ↻
              </button>
              <button
                className="ic-close-btn"
                onClick={onClose}
                aria-label="Close Copilot"
              >
                ✕
              </button>
            </div>
          </div>

          {/* ── Context bar ── */}
          <div className="chat-context-bar">
            <span className="context-chip">
              <span className="context-chip-icon">⚡</span>
              {contextLabel}
            </span>
          </div>

          {/* ── Messages ── */}
          <div className="chat-messages">
            {messages.length === 0 && (
              <motion.div
                className="chat-empty"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
              >
                <div className="chat-empty-icon" aria-hidden="true">🧠</div>
                <p>How can I help you today?</p>
                <p className="chat-empty-sub">
                  Ask me anything about your institution, documents, or accreditation status.
                </p>
                <div className="suggestion-chips">
                  {[
                    "What are my pending tasks?",
                    "Check accreditation readiness",
                    "Summarize recent document uploads",
                    "What modules need attention?",
                  ].map((s) => (
                    <button key={s} onClick={() => handleSuggestion(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}

            <AnimatePresence initial={false}>
              {messages.map((msg, idx) => (
                <motion.div
                  key={idx}
                  className={`chat-message ${msg.role} ${msg.isError ? "error" : ""}`}
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0,  scale: 1    }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                >
                  <div className="message-content">{msg.content}</div>
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="message-sources">
                      {msg.sources.map((s, i) => (
                        <span key={i} className="source-tag">
                          {s.title || "Record"}
                        </span>
                      ))}
                    </div>
                  )}
                  {msg.timestamp && (
                    <div className="message-time">
                      {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>

            {isLoading && (
              <motion.div
                className="chat-message assistant"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <div className="typing-indicator" aria-label="AI is thinking">
                  <span /><span /><span />
                </div>
              </motion.div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* ── Input area ── */}
          <div className="chat-input-area">
            <textarea
              ref={inputRef}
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
