import React from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import './PageShell.css';

/**
 * PageShell — Standardized enterprise page wrapper.
 *
 * Provides consistent: padding, header layout, breadcrumbs,
 * gradient title, stat pills, divider, and entrance animation.
 *
 * @param {string}   title       - Page title text
 * @param {string}   subtitle    - Subtitle / description
 * @param {node}     titleIcon   - Emoji or SVG for title prefix
 * @param {boolean}  gradient    - Apply gradient to title text
 * @param {node[]}   breadcrumbs - Array of { label, onClick? } objects
 * @param {node}     actions     - Right-side action buttons / controls
 * @param {node[]}   stats       - Array of { num, label } for stat pills
 * @param {boolean}  divider     - Show horizontal divider below header
 * @param {boolean}  animate     - Enable entrance animation (default true)
 * @param {string}   className   - Additional class on root element
 */
const PageShell = ({
  title,
  subtitle,
  titleIcon,
  gradient = false,
  breadcrumbs = [],
  actions,
  stats = [],
  divider = false,
  animate = true,
  className = '',
  children,
  ...props
}) => {
  const reducedMotion = useReducedMotion();
  const shouldAnimate = animate && !reducedMotion;

  const motionProps = shouldAnimate
    ? { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] } }
    : {};

  return (
    <div className={`page-shell ${shouldAnimate ? 'animate' : ''} ${className}`} {...props}>

      {/* ── Header ── */}
      <motion.div className="page-shell-header" {...motionProps}>
        <div className="page-shell-header-left">

          {/* Breadcrumbs */}
          {breadcrumbs.length > 0 && (
            <nav className="page-shell-breadcrumbs" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, i) => (
                <React.Fragment key={i}>
                  <span
                    className={`page-shell-breadcrumb-item ${crumb.onClick ? 'clickable' : ''} ${i === breadcrumbs.length - 1 ? 'current' : ''}`}
                    onClick={crumb.onClick}
                    role={crumb.onClick ? 'button' : undefined}
                    tabIndex={crumb.onClick ? 0 : undefined}
                    onKeyDown={crumb.onClick ? (e) => e.key === 'Enter' && crumb.onClick() : undefined}
                    aria-current={i === breadcrumbs.length - 1 ? 'page' : undefined}
                  >
                    {crumb.label}
                  </span>
                  {i < breadcrumbs.length - 1 && (
                    <span className="page-shell-breadcrumb-sep" aria-hidden="true">›</span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          )}

          {/* Title */}
          {title && (
            <h1 className={`page-shell-title ${gradient ? 'gradient' : ''}`}>
              {titleIcon && <span className="page-shell-title-icon" aria-hidden="true">{titleIcon}</span>}
              {title}
            </h1>
          )}

          {/* Subtitle */}
          {subtitle && <p className="page-shell-subtitle">{subtitle}</p>}
        </div>

        {/* Stats + Actions (right side) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
          {stats.length > 0 && (
            <div className="page-shell-stats">
              {stats.map((s, i) => (
                <div key={i} className="page-shell-stat">
                  <span className="page-shell-stat-num">{s.num}</span>
                  <span className="page-shell-stat-label">{s.label}</span>
                </div>
              ))}
            </div>
          )}
          {actions && (
            <div className="page-shell-header-actions">
              {actions}
            </div>
          )}
        </div>
      </motion.div>

      {/* Divider */}
      {divider && <hr className="page-shell-divider" />}

      {/* ── Body ── */}
      <motion.div
        className="page-shell-body"
        initial={shouldAnimate ? { opacity: 0, y: 6 } : false}
        animate={shouldAnimate ? { opacity: 1, y: 0 } : undefined}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1], delay: 0.06 }}
      >
        {children}
      </motion.div>
    </div>
  );
};

export default PageShell;
