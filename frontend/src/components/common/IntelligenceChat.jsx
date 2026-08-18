import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import "./IntelligenceChat.css";
import backendApi from "../../services/api";

// ── Groq Direct Fallback ─────────────────────────────────────────────────────
// When the backend /api/chat/message is unavailable (e.g. production with
// no Python AI backend), we fall back to calling Groq directly from the browser.
// The key is embedded here intentionally for the frontend-only fallback path.
const GROQ_API_KEY    = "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";
const GROQ_MODEL      = "llama3-70b-8192";        // stable, widely available
const GROQ_MODEL_FAST = "llama3-8b-8192";         // fast fallback model
const GROQ_API_URL    = "https://api.groq.com/openai/v1/chat/completions";

const SYSTEM_PROMPT = `You are EduNexus Copilot, an intelligent AI assistant for the EduNexus institutional management platform.
You help administrators, faculty and staff with:
- Accreditation readiness (NAAC, NIRF, NBA frameworks)
- Document management and workflow guidance
- Module and form completion advice
- Institutional data analysis
- Academic process optimization

Be concise, professional, and helpful. Respond in the same language the user writes in.`;

async function callGroqDirect(messages, model = GROQ_MODEL) {
  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${GROQ_API_KEY}`,
      "Content-Type":  "application/json",
    },
    body: JSON.stringify({
      model:       model,
      messages:    messages,
      max_tokens:  1024,
      temperature: 0.7,
    }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const errMsg = err?.error?.message || `Groq error ${response.status}`;
    // If primary model not found, retry with fast model
    if (response.status === 404 && model !== GROQ_MODEL_FAST) {
      return callGroqDirect(messages, GROQ_MODEL_FAST);
    }
    throw new Error(errMsg);
  }
  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

/**
 * IntelligenceChat — Premium AI Copilot floating chat panel.
 * Step 2: Full personal context integration.
 *   - Sends structured locationContext (page, module, form, year) on every request
 *   - Persists conversationId for conversation continuity across messages
 *   - Context bar shows current page / module when available
 */
export default function IntelligenceChat({ isOpen, onClose, locationContext }) {
  const [messages, setMessages]       = useState([]);
  const [input, setInput]             = useState("");
  const [isLoading, setIsLoading]     = useState(false);
  const [conversationId, setConversationId] = useState(null); // Step 2: persist conversation
  const [sessionId, setSessionId]     = useState(null);       // legacy compat
  const [aiStatus, setAiStatus]       = useState("checking");
  // Track conversation for Groq fallback context
  const groqHistoryRef = useRef([{ role: "system", content: SYSTEM_PROMPT }]);
  const messagesEndRef = useRef(null);
  const inputRef       = useRef(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 300);
      checkAIStatus();
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkAIStatus = async () => {
    setAiStatus("checking");
    try {
      // /api/chat/status is a lightweight local check (no Python AI needed)
      const res = await backendApi.get("/api/chat/status", { timeout: 5000 });
      setAiStatus(res.data?.success !== false ? "ready" : "groq-direct");
    } catch (err) {
      // 401 = backend alive but needs auth (still "ready" for authenticated requests)
      if (err?.response?.status === 401) {
        setAiStatus("ready");
      } else {
        // Backend unreachable — use Groq directly from browser
        setAiStatus("groq-direct");
      }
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

    // ── Path 1: Try backend proxy (local dev) ────────────────────────────────────
    if (aiStatus === "ready") {
      try {
        // Step 2: Send structured locationContext with page/module/form/year
        const res = await backendApi.post("/api/chat/message", {
          message:          userInput,
          conversationId:   conversationId || null,   // Step 2: continue conversation
          sessionId:        sessionId || null,         // legacy compat
          locationContext:  locationContext || null,   // Step 2: page/module context
        }, { timeout: 30000 });

        const data = res.data;

        // Step 2: persist conversationId from response for next message
        if (data.conversationId) setConversationId(data.conversationId);
        if (data.session_id)     setSessionId(data.session_id);

        const responseContent =
          data?.message?.content ||
          data?.response ||
          data?.content ||
          "I processed your request but received an empty response.";

        const sources = data?.message?.sources || data?.sources || [];

        // Update Groq history for fallback continuity
        groqHistoryRef.current.push({ role: "user",      content: userInput        });
        groqHistoryRef.current.push({ role: "assistant", content: responseContent  });

        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: responseContent, sources, timestamp: new Date() },
        ]);
        setAiStatus("ready");
        setIsLoading(false);
        return;
      } catch (err) {
        console.warn("[Copilot] Backend failed, trying Groq direct:", err.message);
        setAiStatus("groq-direct");
        // Fall through to Groq direct below
      }
    }

    // ── Path 2: Groq Direct (production fallback) ───────────────────────────
    try {
      // Build Groq messages array with conversation history
      groqHistoryRef.current.push({ role: "user", content: userInput });

      const responseText = await callGroqDirect(groqHistoryRef.current);

      groqHistoryRef.current.push({ role: "assistant", content: responseText });

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: responseText, sources: [], timestamp: new Date() },
      ]);
      setAiStatus("groq-direct");
    } catch (err) {
      console.error("[Copilot] Groq direct error:", err);
      // Pop the user message from history since it failed
      groqHistoryRef.current.pop();

      let errorMsg = "I'm having trouble connecting right now. Please try again.";
      if (err.message?.includes("401"))  errorMsg = "AI API key error. Please contact support.";
      if (err.message?.includes("429"))  errorMsg = "Too many requests. Please wait a moment and try again.";
      if (err.message?.includes("404") || err.message?.includes("does not exist"))
        errorMsg = "AI model unavailable. Please refresh and try again.";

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
    setConversationId(null); // Step 2: reset conversation on clear
    // Reset Groq history to just system prompt
    groqHistoryRef.current = [{ role: "system", content: SYSTEM_PROMPT }];
  };

  // Step 2: context-aware label for context bar
  const contextLabel = locationContext?.page
    ? locationContext.page
    : locationContext?.moduleId
    ? `Module: ${locationContext.moduleId}`
    : "General Context";

  const moduleLabel = locationContext?.moduleId
    ? ` · ${locationContext.moduleId}`
    : "";

  const statusConfig = {
    "ready":       { dot: "#22c55e", label: "AI Ready",     pulse: true  },
    "groq-direct": { dot: "#a855f7", label: "Groq AI ✦",    pulse: true  },
    "offline":     { dot: "#ef4444", label: "Offline",       pulse: false },
    "checking":    { dot: "#eab308", label: "Connecting…",   pulse: true  },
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
                <button className="ic-icon-btn" onClick={clearChat} title="Clear conversation" aria-label="Clear">
                  🗑
                </button>
              )}
              <button className="ic-icon-btn" onClick={checkAIStatus} title="Refresh status" aria-label="Refresh">
                ↻
              </button>
              <button className="ic-close-btn" onClick={onClose} aria-label="Close Copilot">
                ✕
              </button>
            </div>
          </div>

          {/* ── Context bar — Step 2: shows page + module ── */}
          <div className="chat-context-bar">
            <span className="context-chip">
              <span className="context-chip-icon">📍</span>
              {contextLabel}{moduleLabel}
            </span>
            {locationContext?.academicYear && (
              <span className="context-chip" style={{ marginLeft: 6 }}>
                <span className="context-chip-icon">📅</span>
                {locationContext.academicYear}
              </span>
            )}
            {aiStatus === "groq-direct" && (
              <span className="context-chip" style={{ marginLeft: 8, background: "rgba(168,85,247,0.15)", borderColor: "rgba(168,85,247,0.3)", color: "#c084fc" }}>
                Direct Mode
              </span>
            )}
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
                    <button key={s} onClick={() => handleSuggestion(s)}>{s}</button>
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
                        <span key={i} className="source-tag">{s.title || "Record"}</span>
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
