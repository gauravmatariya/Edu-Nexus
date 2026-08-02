import React from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import './Card.css';

/**
 * Card — Enterprise surface component.
 *
 * @param {string}  variant     - elevated | floating | glass | flat
 * @param {number}  depth       - 0..5 (maps to --depth-N elevation token)
 * @param {boolean} glass       - apply glassmorphism surface
 * @param {boolean} interactive - enable hover lift + focus ring
 * @param {boolean} animate     - entrance animation
 * @param {node}    header      - card header content (above children)
 * @param {node}    footer      - card footer content (below children)
 * @param {node}    actions     - action row in footer
 */
const Card = ({
  children,
  className = '',
  variant    = 'elevated',
  depth      = 2,
  glass      = false,
  interactive = false,
  animate    = false,
  header,
  footer,
  actions,
  onClick,
  style,
  ...props
}) => {
  const reducedMotion = useReducedMotion();
  const shouldAnimate = animate && !reducedMotion;

  const classes = [
    'card',
    `card-${variant}`,
    `card-depth-${Math.min(5, Math.max(0, depth))}`,
    glass ? 'card-glass' : '',
    interactive ? 'card-interactive' : '',
    onClick ? 'card-clickable' : '',
    className,
  ].filter(Boolean).join(' ');

  const motionProps = shouldAnimate
    ? {
        initial:    { opacity: 0, y: 14, scale: 0.97 },
        animate:    { opacity: 1, y: 0,  scale: 1    },
        exit:       { opacity: 0, y: 8,  scale: 0.98 },
        transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] },
      }
    : {};

  const Component = shouldAnimate ? motion.div : 'div';

  return (
    <Component
      className={classes}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick(e) : undefined}
      style={{ '--card-depth': depth, ...style }}
      {...(shouldAnimate ? motionProps : {})}
      {...props}
    >
      {header && <div className="card-header">{header}</div>}
      <div className="card-content">{children}</div>
      {(footer || actions) && (
        <div className="card-footer">
          {footer}
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
    </Component>
  );
};

export default React.memo(Card);