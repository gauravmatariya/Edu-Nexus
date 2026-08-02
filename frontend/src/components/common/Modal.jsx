import React, { useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Portal from "./Portal";
import "./Modal.css";

/**
 * Modal — Enterprise glassmorphic dialog.
 *
 * Features:
 * - Animated entrance/exit with spring physics
 * - Glassmorphic backdrop with blur
 * - Body scroll lock when open
 * - Focus trap (tab cycles within modal)
 * - Keyboard (Escape) close
 * - aria-modal, aria-labelledby, aria-describedby
 * - Sizes: small | medium | large | xl | fullscreen
 * - Optional footer slot
 */
const Modal = ({
  isOpen,
  onClose,
  children,
  title,
  subtitle,
  footer,
  size     = "medium",  // small | medium | large | xl | fullscreen
  centered = true,
  backdrop = true,
  keyboard = true,
  className = "",
  ...props
}) => {
  const modalRef = useRef(null);
  const titleId  = title ? `modal-title-${Math.random().toString(36).slice(2, 7)}` : undefined;

  /* ── Body scroll lock ── */
  useEffect(() => {
    if (isOpen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    }
  }, [isOpen]);

  /* ── Focus trap ── */
  useEffect(() => {
    if (!isOpen || !modalRef.current) return;
    const focusable = modalRef.current.querySelectorAll(
      'button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length) focusable[0].focus();

    const handleTab = (e) => {
      if (e.key !== 'Tab') return;
      const first = focusable[0];
      const last  = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last?.focus(); }
      } else {
        if (document.activeElement === last)  { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handleTab);
    return () => document.removeEventListener('keydown', handleTab);
  }, [isOpen]);

  /* ── Escape key ── */
  useEffect(() => {
    if (!keyboard || !isOpen) return;
    const handler = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [keyboard, isOpen, onClose]);

  const handleBackdropClick = useCallback((e) => {
    if (e.target === e.currentTarget) onClose?.();
  }, [onClose]);

  const sizeMap = {
    small:      'modal-sm',
    medium:     'modal-md',
    large:      'modal-lg',
    xl:         'modal-xl',
    fullscreen: 'modal-fullscreen',
  };

  return (
    <Portal>
      <AnimatePresence>
        {isOpen && (
          <div
            style={{
              position: 'fixed', inset: 0,
              zIndex: 'var(--z-index-modal, 1050)',
              display: 'flex',
              alignItems: centered ? 'center' : 'flex-start',
              justifyContent: 'center',
              pointerEvents: 'none',
              paddingTop: centered ? 0 : '5vh',
            }}
          >
            {/* Backdrop */}
            {backdrop && (
              <motion.div
                key="modal-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="modal-backdrop-overlay modal-backdrop--premium"
                style={{ position: 'absolute', inset: 0, pointerEvents: 'auto' }}
                onClick={handleBackdropClick}
                aria-hidden="true"
              />
            )}

            {/* Dialog */}
            <motion.div
              key="modal-wrapper"
              ref={modalRef}
              initial={{ opacity: 0, scale: 0.88, y: 28 }}
              animate={{ opacity: 1, scale: 1,    y: 0  }}
              exit={{    opacity: 0, scale: 0.94,  y: 16 }}
              transition={{ type: 'spring', stiffness: 340, damping: 28 }}
              className={`modal-wrapper ${sizeMap[size] || 'modal-md'} ${centered ? 'modal-centered' : ''} ${className}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              style={{ pointerEvents: 'auto', zIndex: 1 }}
              {...props}
            >
              <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                {title && (
                  <div className="modal-header">
                    <div>
                      <h2 className="modal-title" id={titleId}>{title}</h2>
                      {subtitle && <p className="modal-subtitle">{subtitle}</p>}
                    </div>
                    <button
                      className="modal-close-btn"
                      onClick={onClose}
                      aria-label="Close dialog"
                      type="button"
                    >
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                        <line x1="1" y1="1" x2="13" y2="13"/>
                        <line x1="13" y1="1" x2="1" y2="13"/>
                      </svg>
                    </button>
                  </div>
                )}
                <div className="modal-body">{children}</div>
                {footer && <div className="modal-footer">{footer}</div>}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
};

Modal.defaultProps = {
  isOpen:   false,
  onClose:  () => {},
  title:    "",
  size:     "medium",
  centered: true,
  backdrop: true,
  keyboard: true,
};

export default Modal;
