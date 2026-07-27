import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const ProgressLoader = ({ 
  steps = [], 
  currentStepIndex = 0, 
  title = "Processing...", 
  description = "Please wait while we complete the operation.",
  visible = true
}) => {
  if (!visible) return null;

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '1rem',
      padding: '1.5rem',
      background: 'var(--color-surface)',
      border: '1px solid var(--color-surface-border)',
      borderRadius: 'var(--radius-lg)',
      boxShadow: 'var(--shadow-md)',
      maxWidth: '400px',
      margin: '0 auto'
    }}>
      <div style={{ textAlign: 'center' }}>
        <h3 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--color-text-primary)' }}>{title}</h3>
        <p style={{ margin: '0.5rem 0 0', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>{description}</p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
        {steps.map((step, index) => {
          const isActive = index === currentStepIndex;
          const isCompleted = index < currentStepIndex;
          const isPending = index > currentStepIndex;

          return (
            <div key={index} style={{
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
              opacity: isPending ? 0.5 : 1,
              transition: 'var(--transition)'
            }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '24px',
                height: '24px',
                borderRadius: '50%',
                background: isCompleted ? 'var(--color-success)' : isActive ? 'var(--color-primary-glow)' : 'var(--color-surface-border)',
                color: isCompleted ? 'white' : isActive ? 'var(--color-primary)' : 'var(--color-text-muted)',
                fontSize: '0.75rem',
                flexShrink: 0
              }}>
                {isCompleted ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                ) : isActive ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                    style={{ width: '12px', height: '12px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%' }}
                  />
                ) : (
                  index + 1
                )}
              </div>
              <span style={{ 
                fontSize: '0.9rem', 
                fontWeight: isActive ? 600 : 400,
                color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)'
              }}>
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ProgressLoader;
