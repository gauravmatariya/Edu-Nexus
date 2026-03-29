import React from "react";

/**
 * Modal — reusable overlay + card wrapper.
 *
 * Props:
 *  onClose    - called when the overlay background is clicked
 *  children   - modal body content
 *  maxWidth   - optional inline max-width for the modal box (default "500px")
 *  style      - optional extra styles for the modal box
 */
function Modal({ onClose, children, maxWidth = "500px", style = {} }) {
  return (
    <div
      className="modal-overlay animate-fade-in"
      onClick={onClose}
    >
      <div
        className="modal-box"
        style={{ maxWidth, ...style }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export default Modal;
