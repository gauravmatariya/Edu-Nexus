import React, { Suspense, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import './AIProcessingViz.css';

/* ── Check Hardware Capability ── */
const isLowPower = () => {
  try {
    const cores = navigator.hardwareConcurrency || 4;
    return cores <= 2;
  } catch { return false; }
};

/* ── Premium Cinematic 2D/CSS-3D Holographic Fallback ── */
const AIProcessingFallback = ({ stage, stages, progress, compact, label }) => {
  return (
    <div className="ai-viz-fallback">
      {/* Holographic tilted rings */}
      <div className="ai-viz-ring ai-viz-ring-1" />
      <div className="ai-viz-ring ai-viz-ring-2" />
      <div className="ai-viz-ring ai-viz-ring-3" />

      {/* Orbiting particle field */}
      <div className="ai-viz-particle" aria-hidden="true" />
      <div className="ai-viz-particle" aria-hidden="true" />
      <div className="ai-viz-particle" aria-hidden="true" />
      <div className="ai-viz-particle" aria-hidden="true" />
      <div className="ai-viz-particle" aria-hidden="true" />
      <div className="ai-viz-particle" aria-hidden="true" />

      {/* Energy core */}
      <div className="ai-viz-core" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/>
        </svg>
      </div>
    </div>
  );
};

/* ── 3D R3F Orbital Component (lazy) ── */
let ThreeOrb = null;
try {
  // Dynamic import guard — if r3f is available, load it lazily
  ThreeOrb = React.lazy(() =>
    import('./AIOrb3D').catch(() => ({
      default: AIProcessingFallback,
    }))
  );
} catch (e) {
  ThreeOrb = null;
}

/* ── Step list ── */
const StepList = ({ stages, currentStep }) => (
  <div className="ai-viz-steps" role="list" aria-label="Processing steps">
    {stages.map((s, i) => {
      const isActive    = i === currentStep;
      const isCompleted = i < currentStep;
      return (
        <div
          key={i}
          className={`ai-viz-step ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
          role="listitem"
          aria-current={isActive ? 'step' : undefined}
        >
          <div className="ai-viz-step-dot" aria-hidden="true">
            {isCompleted ? (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <polyline points="1 6 5 10 11 2"/>
              </svg>
            ) : isActive ? (
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                style={{ width: 12, height: 12, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%' }}
              />
            ) : (
              <span>{i + 1}</span>
            )}
          </div>
          <span className="ai-viz-step-text">{s.label || s}</span>
        </div>
      );
    })}
  </div>
);

/* ── Progress bar ── */
const ProgressBar = ({ progress }) => (
  <div className="ai-viz-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
    <div className="ai-viz-progress-track">
      <div className="ai-viz-progress-fill" style={{ width: `${progress}%` }} />
    </div>
  </div>
);

/**
 * AIProcessingViz — Premium AI processing visualization.
 *
 * Uses CSS 2D orbital animation by default. If @react-three/fiber is available
 * and the device has sufficient hardware, renders a 3D orb via AIOrb3D.
 *
 * @param {number}   stage       - Current active step index
 * @param {number}   progress    - 0–100 progress percentage
 * @param {string[]} stages      - Array of { label, description } stage objects
 * @param {string}   title       - Heading text
 * @param {string}   description - Supporting description
 * @param {boolean}  compact     - Compact inline layout
 * @param {boolean}  showSteps   - Show step list
 * @param {boolean}  showProgress- Show progress bar
 */
const AIProcessingViz = ({
  stage       = 0,
  progress    = 0,
  stages      = [],
  title       = 'AI Processing',
  description = 'Analyzing your data…',
  compact     = false,
  showSteps   = true,
  showProgress = true,
}) => {
  const reducedMotion = useReducedMotion();
  const use2D = reducedMotion || isLowPower() || !ThreeOrb;

  const currentStage = stages[stage] || {};
  const stageLabel   = currentStage.label || `Step ${stage + 1}`;
  const stageDesc    = currentStage.description || description;

  return (
    <div className={`ai-viz-container ${compact ? 'compact' : ''}`} aria-label="AI processing in progress">
      {/* Orb */}
      <div className={`ai-viz-canvas ${compact ? 'compact' : ''}`}>
        {use2D || !ThreeOrb ? (
          <AIProcessingFallback stage={stage} stages={stages} progress={progress} compact={compact} />
        ) : (
          <Suspense fallback={<AIProcessingFallback />}>
            <ThreeOrb stage={stage} progress={progress} reducedMotion={reducedMotion} />
          </Suspense>
        )}
      </div>

      {/* Info */}
      <div className="ai-viz-info">
        <AnimatePresence mode="wait">
          <motion.div
            key={stageLabel}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
          >
            {stages.length > 0 && (
              <div className="ai-viz-stage-label">
                Stage {stage + 1} of {stages.length}
              </div>
            )}
            <div className="ai-viz-title">{title}</div>
            <div className="ai-viz-desc">{stageDesc}</div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Progress */}
      {showProgress && <ProgressBar progress={progress} />}

      {/* Steps */}
      {showSteps && stages.length > 0 && !compact && (
        <StepList stages={stages} currentStep={stage} />
      )}
    </div>
  );
};

export default AIProcessingViz;
