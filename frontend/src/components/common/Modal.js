import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import "./Modal.css";

const Modal = ({
  isOpen,
  onClose,
  children,
  title,
  size = "medium", // small, medium, large, fullscreen
  centered = true,
  backdrop = true,
  keyboard = true,
  ...props
}) => {
  const handleClose = (e) => {
    if (e.target === e.currentTarget && onClose) {
      onClose();
    }
  };

  const handleKeyDown = (e) => {
    if (keyboard && e.key === "Escape" && onClose) {
      onClose();
    }
  };

  // Size mapping
  const sizeMap = {
    small: "modal-sm",
    medium: "modal-md",
    large: "modal-lg",
    fullscreen: "modal-fullscreen",
  };

  return (
    <>
      {backdrop && (
        <div
          className="modal-backdrop"
          onClick={handleClose}
          onKeyDown={handleKeyDown}
          tabIndex="-1"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="modal-backdrop-overlay"
          />
        </div>
      )}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 300, damping: 20 }}
            className={`modal-wrapper ${sizeMap[size]} ${centered ? "modal-centered" : ""}`}
            role="dialog"
            aria-modal="true"
            {...props}
          >
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              {title && (
                <div className="modal-header">
                  <h2 className="modal-title">{title}</h2>
                  <button className="modal-close-btn" onClick={handleClose} aria-label="Close">
                    ×
                  </button>
                </div>
              )}
              <div className="modal-body">
                {children}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

Modal.defaultProps = {
  isOpen: false,
  onClose: () => {},
  title: "",
  size: "medium",
  centered: true,
  backdrop: true,
  keyboard: true,
};

export default Modal;