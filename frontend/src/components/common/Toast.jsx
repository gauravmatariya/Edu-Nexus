import React from "react";

/**
 * Toast — global notification banner.
 *
 * Props:
 *  message  - string to display (empty = hidden)
 *  type     - "success" | "error" | ""
 */
function Toast({ message, type }) {
  return (
    <div className={`toast-container ${message ? "visible" : ""} ${type}`}>
      <div className="toast-content">
        {type === "error" ? "⚠️" : "✅"} {message}
      </div>
    </div>
  );
}

export default Toast;
