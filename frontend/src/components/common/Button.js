import React, { useState } from "react";
import { motion } from "framer-motion";
import "./Button.css";

const Button = ({
  children,
  variant = "primary",
  size = "medium",
  leftIcon,
  rightIcon,
  isLoading = false,
  isDisabled = false,
  onClick,
  ...props
}) => {
  const [isPressed, setIsPressed] = useState(false);

  const handleMouseDown = () => setIsPressed(true);
  const handleMouseUp = () => setIsPressed(false);
  const handleMouseLeave = () => setIsPressed(false);

  const baseClasses = "btn";
  const variantClasses = `btn-${variant}`;
  const sizeClasses = `btn-${size}`;
  const iconClasses = leftIcon || rightIcon ? "btn-has-icon" : "";

  const getButtonContent = () => {
    if (isLoading) {
      return (
        <motion.span
          className="btn-loading-indicator"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "1.25rem",
            height: "1.25rem",
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="spin-slow"
          >
            <line x1="12" y1="2" x2="12" y2="6"></line>
            <line x1="12" y1="18" x2="12" y2="22"></line>
            <line x1="4.22" y1="4.22" x2="7.76" y2="7.76"></line>
            <line x1="16.24" y1="16.24" x2="19.78" y2="19.78"></line>
            <line x1="2" y1="12" x2="6" y2="12"></line>
            <line x1="18" y1="12" x2="22" y2="12"></line>
            <line x1="4.22" y1="19.78" x2="7.76" y2="16.24"></line>
            <line x1="16.24" y1="7.76" x2="19.78" y2="4.22"></line>
          </svg>
        </motion.span>
      )
    }

    return (
      <>
        {leftIcon && (
          <span className="btn-icon-left">{leftIcon}</span>
        )}
        <span className="btn-text">{children}</span>
        {rightIcon && (
          <span className="btn-icon-right">{rightIcon}</span>
        )}
      </>
    );
  };

  return (
    <motion.button
      className={`${baseClasses} ${variantClasses} ${sizeClasses} ${iconClasses} ${isPressed ? "btn-pressed" : ""} ${isDisabled ? "btn-disabled" : ""}`}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      onClick={isDisabled || isLoading ? undefined : onClick}
      disabled={isDisabled || isLoading}
      {...props}
    >
      {getButtonContent()}
    </motion.button>
  );
};

export default React.memo(Button);