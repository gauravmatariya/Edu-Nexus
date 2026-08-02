import React from 'react';
import './Badge.css';

/**
 * Badge — Centralized status/label tag component.
 *
 * Replaces all scattered inline <span> badges across the platform.
 * Supports dark and light themes via design system tokens.
 *
 * @param {string}   variant   - default | primary | success | warning | danger | info | ai
 * @param {string}   size      - sm | md | lg
 * @param {boolean}  dot       - shows a leading colored dot
 * @param {boolean}  pulseDot  - shows an animated pulsing dot (for live status)
 * @param {node}     icon      - leading icon node
 * @param {function} onDismiss - if provided, shows a dismiss (×) button
 */
const Badge = ({
  children,
  variant = 'default',
  size    = 'md',
  dot     = false,
  pulseDot = false,
  icon,
  onDismiss,
  className = '',
  style,
  ...props
}) => {
  return (
    <span
      className={`badge badge-${variant} badge-${size} ${className}`}
      style={style}
      {...props}
    >
      {pulseDot && <span className="badge-dot-pulse" aria-hidden="true" />}
      {dot && !pulseDot && <span className="badge-dot" aria-hidden="true" />}
      {icon && <span className="badge-icon" aria-hidden="true">{icon}</span>}
      {children}
      {onDismiss && (
        <button
          className="badge-dismiss"
          onClick={onDismiss}
          aria-label="Remove"
          type="button"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="1" y1="1" x2="9" y2="9" />
            <line x1="9" y1="1" x2="1" y2="9" />
          </svg>
        </button>
      )}
    </span>
  );
};

export default React.memo(Badge);
