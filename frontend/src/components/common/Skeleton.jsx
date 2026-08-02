import React from 'react';
import './Skeleton.css';

/**
 * Skeleton — Premium loading placeholder replacing all generic spinners.
 *
 * Usage:
 *   <Skeleton variant="text" size="md" width="60%" />
 *   <Skeleton variant="circle" width={48} height={48} />
 *   <Skeleton variant="card" height={200} />
 *   <Skeleton.Group lines={3} />
 *   <Skeleton.TableRows rows={5} />
 */
const Skeleton = ({
  variant = 'rect',  // text | circle | rect | card
  size,              // sm | md | lg | xl | 2xl | 3xl | 4xl (height preset)
  width,
  height,
  className = '',
  style,
  ...props
}) => {
  const classes = [
    'skeleton',
    `skeleton-${variant}`,
    size ? `skeleton-h-${size}` : '',
    className,
  ].filter(Boolean).join(' ');

  const inlineStyle = {
    width:  width  ? (typeof width  === 'number' ? `${width}px`  : width)  : undefined,
    height: height ? (typeof height === 'number' ? `${height}px` : height) : undefined,
    ...style,
  };

  return <span className={classes} style={inlineStyle} aria-hidden="true" {...props} />;
};

/**
 * Skeleton.Group — renders a group of stacked text skeletons.
 */
Skeleton.Group = function SkeletonGroup({ lines = 3, className = '' }) {
  return (
    <div className={`skeleton-group ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          variant="text"
          size="sm"
          style={{ width: i === lines - 1 ? '55%' : `${75 + Math.random() * 25}%` }}
        />
      ))}
    </div>
  );
};

/**
 * Skeleton.Card — renders a standard card loading placeholder.
 */
Skeleton.Card = function SkeletonCard({ className = '', style }) {
  return (
    <div
      className={`skeleton skeleton-card ${className}`}
      style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px', ...style }}
      aria-hidden="true"
    >
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
        <Skeleton variant="circle" width={42} height={42} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Skeleton variant="text" size="md" style={{ width: '60%' }} />
          <Skeleton variant="text" size="sm" style={{ width: '40%' }} />
        </div>
      </div>
      <Skeleton variant="rect" size="3xl" />
    </div>
  );
};

/**
 * Skeleton.TableRows — renders multiple table row placeholders.
 */
Skeleton.TableRows = function SkeletonTableRows({ rows = 5, className = '' }) {
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-table-row">
          <Skeleton variant="circle" width={36} height={36} style={{ flexShrink: 0 }} />
          <Skeleton variant="text" size="sm" style={{ width: `${50 + (i % 3) * 15}%` }} />
          <Skeleton variant="text" size="sm" style={{ width: '20%' }} />
          <Skeleton variant="text" size="sm" style={{ width: '12%' }} />
        </div>
      ))}
    </div>
  );
};

export default Skeleton;
