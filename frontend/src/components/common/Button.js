import React, { useState } from "react";
import { motion } from "framer-motion";
import "./Button.css";

/**
 * Button — Enterprise design system button.
 *
 * @param {string}   variant    - primary|secondary|ghost|outline|danger|success|ai|warning
 * @param {string}   size       - xs|small|medium|large|xl
 * @param {node}     leftIcon   - icon rendered before label
 * @param {node}     rightIcon  - icon rendered after label
 * @param {boolean}  isLoading  - shows spinner, disables interaction
 * @param {boolean}  isDisabled - disables the button
 * @param {boolean}  fullWidth  - stretches to container width
 * @param {boolean}  iconOnly   - square aspect-ratio, no padding (use with icon)
 */
const LoadingSpinner = () => (
  <svg
    width="15" height="15" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2.5"
    strokeLinecap="round" strokeLinejoin="round"
    style={{ animation: 'orbitalSpin 0.8s linear infinite' }}
    aria-hidden="true"
  >
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
  </svg>
);

const Button = ({
  children,
  variant    = "primary",
  size       = "medium",
  leftIcon,
  rightIcon,
  isLoading  = false,
  isDisabled = false,
  fullWidth  = false,
  iconOnly   = false,
  onClick,
  type       = "button",
  className  = "",
  ...props
}) => {
  const [isPressed, setIsPressed] = useState(false);

  const classes = [
    "btn",
    `btn-${variant}`,
    `btn-${size}`,
    fullWidth  ? "btn-full"      : "",
    iconOnly   ? "btn-icon-only" : "",
    isLoading  ? "btn-loading"   : "",
    isDisabled ? "btn-disabled"  : "",
    isPressed  ? "btn-pressed"   : "",
    className,
  ].filter(Boolean).join(" ");

  return (
    <motion.button
      type={type}
      className={classes}
      onMouseDown={() => setIsPressed(true)}
      onMouseUp={() => setIsPressed(false)}
      onMouseLeave={() => setIsPressed(false)}
      onTouchStart={() => setIsPressed(true)}
      onTouchEnd={() => setIsPressed(false)}
      onClick={isDisabled || isLoading ? undefined : onClick}
      disabled={isDisabled || isLoading}
      aria-busy={isLoading || undefined}
      aria-disabled={isDisabled || undefined}
      whileTap={!isDisabled && !isLoading ? { scale: 0.97 } : undefined}
      transition={{ duration: 0.1 }}
      {...props}
    >
      {isLoading ? (
        <LoadingSpinner />
      ) : (
        <>
          {leftIcon  && <span className="btn-icon-left"  aria-hidden="true">{leftIcon}</span>}
          {children  && <span className="btn-text">{children}</span>}
          {rightIcon && <span className="btn-icon-right" aria-hidden="true">{rightIcon}</span>}
        </>
      )}
    </motion.button>
  );
};

export default React.memo(Button);