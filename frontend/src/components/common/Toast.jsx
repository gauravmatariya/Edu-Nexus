import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

/**
 * Toast — Premium animated notification banner.
 *
 * Props:
 *  message  - string to display (empty = hidden)
 *  type     - "success" | "error" | "info" | ""
 */
function Toast({ message, type }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (message) {
      setVisible(true);
    } else {
      setVisible(false);
    }
  }, [message]);

  const icons = {
    success: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
    ),
    error: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    ),
    info: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="16" x2="12" y2="12"/>
        <line x1="12" y1="8" x2="12.01" y2="8"/>
      </svg>
    ),
  };

  const icon = icons[type] || icons.info;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div 
          initial={{ opacity: 0, y: 50, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 400, damping: 25 }}
          className={`toast-container visible ${type || ""}`}
          style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999 }}
        >
          <div className="toast-content" style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 24px", background: "var(--glass)", backdropFilter: "blur(20px)", borderRadius: "var(--radius-lg)", border: "var(--glass-border)", boxShadow: "var(--shadow-lg)" }}>
            <span className="toast-icon" style={{ display: "flex", color: type === "success" ? "var(--success)" : type === "error" ? "var(--error)" : "var(--primary)" }}>{icon}</span>
            <span className="toast-message" style={{ fontWeight: 500, fontSize: "0.95rem" }}>{message}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default Toast;
