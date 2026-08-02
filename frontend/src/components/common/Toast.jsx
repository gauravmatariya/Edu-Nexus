import React, { useEffect, useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Portal from "./Portal";

/* ── Toast Type Config ── */
const TYPES = {
  success: {
    color: 'var(--color-success)',
    bg:    'var(--color-success-bg)',
    border:'var(--color-success-border)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
    ),
  },
  error: {
    color: 'var(--color-error)',
    bg:    'var(--color-error-bg)',
    border:'var(--color-error-border)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    ),
  },
  warning: {
    color: 'var(--color-warning)',
    bg:    'var(--color-warning-bg)',
    border:'var(--color-warning-border)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
      </svg>
    ),
  },
  info: {
    color: 'var(--color-info)',
    bg:    'var(--color-info-bg)',
    border:'var(--color-info-border)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
      </svg>
    ),
  },
};
TYPES.default = TYPES.info;

/* ── Individual Toast ── */
const ToastItem = ({ message, type = 'info', duration = 4500, onDismiss }) => {
  const [progress, setProgress] = useState(100);
  const intervalRef = useRef(null);
  const cfg = TYPES[type] || TYPES.info;

  useEffect(() => {
    if (!duration) return;
    const step = 100 / (duration / 50);
    intervalRef.current = setInterval(() => {
      setProgress(p => {
        if (p <= 0) { clearInterval(intervalRef.current); onDismiss(); return 0; }
        return p - step;
      });
    }, 50);
    return () => clearInterval(intervalRef.current);
  }, [duration, onDismiss]);

  const handleMouseEnter = () => clearInterval(intervalRef.current);
  const handleMouseLeave = () => {
    if (!duration) return;
    const step = 100 / (duration / 50);
    intervalRef.current = setInterval(() => {
      setProgress(p => {
        if (p <= 0) { clearInterval(intervalRef.current); onDismiss(); return 0; }
        return p - step;
      });
    }, 50);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 80, scale: 0.92 }}
      animate={{ opacity: 1, x: 0,  scale: 1    }}
      exit={{    opacity: 0, x: 80, scale: 0.92  }}
      transition={{ type: 'spring', stiffness: 340, damping: 28 }}
      role="alert"
      aria-live="polite"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{
        position:     'relative',
        background:   'var(--color-surface)',
        border:       `1px solid ${cfg.border}`,
        borderLeft:   `3px solid ${cfg.color}`,
        borderRadius: 'var(--radius-2xl)',
        boxShadow:    'var(--depth-4)',
        padding:      '12px 16px',
        display:      'flex',
        alignItems:   'center',
        gap:          '12px',
        minWidth:     '280px',
        maxWidth:     '420px',
        overflow:     'hidden',
        color:        'var(--color-text-primary)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Icon */}
      <span style={{ color: cfg.color, flexShrink: 0, display: 'flex' }}>{cfg.icon}</span>

      {/* Message */}
      <span style={{ flex: 1, fontSize: 'var(--font-size-sm)', fontWeight: 'var(--font-weight-medium)', lineHeight: 1.5 }}>
        {message}
      </span>

      {/* Dismiss */}
      <button
        onClick={onDismiss}
        aria-label="Dismiss notification"
        type="button"
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--color-text-muted)', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '2px', borderRadius: 'var(--radius-md)',
          transition: 'color var(--motion-fast) ease',
        }}
        onMouseEnter={e => e.currentTarget.style.color = 'var(--color-text-primary)'}
        onMouseLeave={e => e.currentTarget.style.color = 'var(--color-text-muted)'}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <line x1="1" y1="1" x2="12" y2="12"/><line x1="12" y1="1" x2="1" y2="12"/>
        </svg>
      </button>

      {/* Progress bar */}
      {duration > 0 && (
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          height: '2px', background: 'var(--color-border-subtle)',
        }}>
          <div style={{
            height: '100%',
            width:  `${progress}%`,
            background: cfg.color,
            transition: 'width 50ms linear',
            borderRadius: 'var(--radius-full)',
          }} />
        </div>
      )}
    </motion.div>
  );
};

/**
 * Toast — Upgraded enterprise notification.
 *
 * Supports: success | error | warning | info
 * Auto-dismiss with progress bar.
 * Hover to pause. Manual dismiss button.
 * aria-live for screen readers.
 *
 * Legacy single-toast API still works:
 *   <Toast message="Saved!" type="success" />
 */
function Toast({ message, type = 'info', duration = 4500 }) {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    if (!message) return;
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
  }, [message, type]);

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <Portal>
      <div
        aria-live="polite"
        aria-atomic="false"
        style={{
          position: 'fixed',
          top: '20px', right: '20px',
          zIndex: 'var(--z-index-toast, 1070)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          pointerEvents: 'none',
        }}
      >
        <AnimatePresence mode="popLayout">
          {toasts.map(t => (
            <div key={t.id} style={{ pointerEvents: 'auto' }}>
              <ToastItem
                message={t.message}
                type={t.type}
                duration={duration}
                onDismiss={() => dismiss(t.id)}
              />
            </div>
          ))}
        </AnimatePresence>
      </div>
    </Portal>
  );
}

export default Toast;
