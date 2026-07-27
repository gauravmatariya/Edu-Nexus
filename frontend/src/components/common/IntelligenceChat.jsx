import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import "./IntelligenceChat.css";

// This component expects a context or props with an active session
export default function IntelligenceChat({ isOpen, onClose, contextData }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);
  
  // Note: in a real implementation, we'd use useIntelligence hook to fetch history
  // and manage the session. This is the UI component.

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim()) return;

    const userMsg = { role: "user", content: input, timestamp: new Date() };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    try {
      // Real API call would go here. For now, simulate a streaming response via fetch
      // if using SSE, or just a simple POST request if not streaming.
      
      const token = localStorage.getItem("token");
      const res = await fetch("http://localhost:5000/api/chat/message", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          message: input,
          sessionId: null, // Will create new session if null
          workspaceContext: contextData?.workspace_state
        })
      });
      
      const data = await res.json();
      
      if (data.message) {
        setMessages((prev) => [...prev, data.message]);
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => [...prev, { 
        role: "assistant", 
        content: "Sorry, I encountered an error. Please try again.",
        isError: true 
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="intelligence-chat-panel"
          initial={{ x: "100%", opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: "100%", opacity: 0 }}
          transition={{ type: "spring", damping: 25, stiffness: 200 }}
        >
          <div className="chat-header">
            <div className="header-title">
              <span className="ai-icon">✨</span>
              <h3>EduNexus Copilot</h3>
            </div>
            <button className="close-btn" onClick={onClose}>×</button>
          </div>
          
          <div className="chat-context-bar">
            {contextData?.workspace_state?.module_id ? (
              <span className="context-chip">
                Context: Module {contextData.workspace_state.module_id}
              </span>
            ) : (
              <span className="context-chip">General Context</span>
            )}
          </div>

          <div className="chat-messages">
            {messages.length === 0 && (
              <div className="chat-empty">
                <p>How can I help you today?</p>
                <div className="suggestion-chips">
                  <button onClick={() => setInput("What are my pending tasks?")}>What are my pending tasks?</button>
                  <button onClick={() => setInput("Check accreditation readiness")}>Check accreditation readiness</button>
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
                    Sources: {msg.sources.map((s, i) => (
                      <span key={i} className="source-tag">{s.title || "Record"}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            
            {isLoading && (
              <div className="chat-message assistant loading">
                <div className="typing-indicator">
                  <span></span><span></span><span></span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="chat-input-area">
            <textarea
              placeholder="Ask Copilot..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyPress}
              rows={1}
            />
            <button 
              className="send-btn" 
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13"></line>
                <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
              </svg>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
