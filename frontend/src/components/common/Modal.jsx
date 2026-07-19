import React from "react";

import Portal from "./Portal";

/**
 * Modal — reusable overlay + card wrapper.
 * Now uses a Portal to render outside the page container, preventing overflow/clipping bugs.
 *
 * Props:
 *  onClose    - called when the overlay background is clicked
 *  children   - modal body content
 *  maxWidth   - optional inline max-width for the modal box (default "500px")
 *  style      - optional extra styles for the modal box
 */
function Modal({ onClose, children, maxWidth = "500px", style = {} }) {
  return (
    <Portal>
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
    </Portal>
  );
}

export default Modal;
